import React, { useState, useEffect, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { useNavigate } from 'react-router-dom';
import iconCine from '@/assets/images/iconCine.svg';
import {
  LayoutDashboard,
  Users as UsersIcon,
  Clapperboard,
  Package,
  FileText,
  Ticket as TicketIcon,
  CreditCard,
  ScanLine,
  LogOut,
  Settings,
  Mail,
  MailOpen,
  User,
  Menu,
  X,
  CalendarClock,
  Percent,
  ChevronDown,
  ChevronRight,
  Building2,
  ShieldCheck,
  History,
  UploadCloud,
  Search,
  Folder,
  FolderOpen,
  PanelLeftClose,
  PanelLeftOpen,
  AlertTriangle,
  Banknote
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { request } from '@/lib/api/http';
import { useQuery } from '@tanstack/react-query';
import { roleDisplayName } from '@/pages/admin/roleConstants';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { useStaffStore } from '@/store/staffStore';
import { performLogout } from '@/lib/auth-utils';
import { getActionItemsCountApi } from '@/lib/api/admin';
import { UNMATCHED_TRANSFERS_CHANGED_EVENT } from '@/components/admin/content/UnmatchedTransfersContent';
import { text_matches } from '@/lib/search-text';
import { Skeleton } from '@/components/ui/skeleton';

// How often the sidebar asks for the number of things staff must handle (the red alert, see ActionItemsContent)
const UNMATCHED_COUNT_REFRESH_MS = 60 * 1000;
// How long the role names under the staff name are reused before they are asked again
const STAFF_ROLE_STALE_MS = 5 * 60 * 1000;

// Last known "Việc cần xử lý" count: every admin page mounts its own layout, so the next page shows the red alert at
// once instead of popping it in (and pushing the menu down) after the count request
let last_action_items_count = 0;



interface Props {
  active:
    | 'dashboard'
    | 'users'
    | 'movies'
    | 'showtimes'
    | 'toys'
    | 'posts'
    | 'transactions'
    | 'action-items'
    | 'tickets'
    | 'vouchers'
    | 'deleted-vouchers'
    | 'ticket-check'
    | 'uploads'
    | 'email-logs'
    | 'email-templates'
    | 'settings'
    | 'branches'
    | 'staff'
    | 'roles'
    | 'audit-logs'
    | 'profile';
  setActive: React.Dispatch<React.SetStateAction<Props['active']>>;
  adminEmailState?: string;
  handleLogout: () => void;
  fullWidth?: boolean;
  contentClassName?: string;
  children: React.ReactNode;
}

interface SidebarMenuItem {
  key: Props['active'];
  label: string;
  icon: React.ReactNode;
  module?: string;
  action?: string;
}

interface SidebarMenuGroup {
  id: string;
  title: string;
  icon: React.ReactNode;
  items: SidebarMenuItem[];
}

export default function AdminLayout({
  active,
  setActive,
  handleLogout,
  fullWidth = false,
  contentClassName,
  children
}: Props) {
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('admin_sidebar_collapsed') === 'true';
  });
  // The collapsed icon rail only exists from lg (1024px) up; the drawer below lg always shows labels
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1024px)').matches
  );
  useEffect(() => {
    const media_query = window.matchMedia('(min-width: 1024px)');
    const on_change = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    media_query.addEventListener('change', on_change);
    return () => media_query.removeEventListener('change', on_change);
  }, []);
  const isRail = isCollapsed && isDesktop;
  const [searchQuery, setSearchQuery] = useState('');
  const permissions = useStaffPermissions();
  const isSuperAdmin = useIsSuperAdmin();
  const staff = useStaffStore((state) => state.staff);

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('admin_sidebar_collapsed', String(next));
      return next;
    });
  };

  const staffEmail = staff?.email || 'Nhân viên';
  const staffName = staff?.fullname || staffEmail;
  // The role under the name: the stored session only knows "super admin or not", the role names come from the server
  // (same query as the profile page, so the two share one request)
  const { data: meData, isPending: isMePending } = useQuery({
    queryKey: ['staff-me'],
    queryFn: () => request<{ roleNames?: string[] }>('/api/admin/auth/me'),
    enabled: !isSuperAdmin,
    staleTime: STAFF_ROLE_STALE_MS
  });
  const roleNames = (meData?.roleNames || []).map(roleDisplayName);
  const roleLabel = isSuperAdmin ? 'Siêu quản trị' : roleNames.length > 0 ? roleNames.join(', ') : 'Nhân viên';
  // While the role names are still on their way, a placeholder chip instead of 'Nhân viên' that then changes
  const isRoleLoading = !isSuperAdmin && isMePending;

  const menuGroups: SidebarMenuGroup[] = [
    {
      id: 'overview',
      title: 'Tổng quan',
      icon: <LayoutDashboard className="h-4 w-4 text-blue-400" />,
      items: [
        { key: 'dashboard', label: 'Bảng điều khiển', icon: <LayoutDashboard className="h-4 w-4 text-blue-400" /> }
      ]
    },
    {
      id: 'cinema_ops',
      title: 'Vận hành rạp',
      icon: <Clapperboard className="h-4 w-4 text-emerald-400" />,
      items: [
        { key: 'movies', label: 'Danh sách phim', icon: <Clapperboard className="h-4 w-4 text-emerald-400" /> },
        { key: 'showtimes', label: 'Lịch chiếu phim', icon: <CalendarClock className="h-4 w-4 text-emerald-400" /> },
        { key: 'tickets', label: 'Gói vé & bảng giá', icon: <TicketIcon className="h-4 w-4 text-emerald-400" /> },
        // TẠM ẨN ĐỒ CHƠI (20261110): khách chưa dùng module đồ chơi nên ẩn khỏi giao diện. API, DB và các file Toys* vẫn giữ nguyên. Tìm "TẠM ẨN ĐỒ CHƠI" để mở lại.
        // { key: 'toys', label: 'Đồ chơi & quà tặng', icon: <Package className="h-4 w-4 text-emerald-400" /> },
        { key: 'posts', label: 'Bài viết & bảng tin', icon: <FileText className="h-4 w-4 text-emerald-400" /> }
      ]
    },
    {
      id: 'sales_customers',
      title: 'Kinh doanh & vé',
      icon: <CreditCard className="h-4 w-4 text-amber-400" />,
      items: [
        { key: 'transactions', label: 'Đơn hàng', icon: <CreditCard className="h-4 w-4 text-amber-400" /> },
        { key: 'action-items', label: 'Việc cần xử lý', icon: <Banknote className="h-4 w-4 text-amber-400" /> },
        { key: 'vouchers', label: 'Mã giảm giá (Voucher)', icon: <Percent className="h-4 w-4 text-amber-400" /> },
        { key: 'ticket-check', label: 'Soát vé', icon: <ScanLine className="h-4 w-4 text-amber-400" /> },
        { key: 'users', label: 'Tài khoản khách hàng', icon: <UsersIcon className="h-4 w-4 text-amber-400" /> }
      ]
    },
    {
      id: 'system_management',
      title: 'Quản trị & nhân sự',
      icon: <Building2 className="h-4 w-4 text-purple-400" />,
      items: [
        { key: 'branches', label: 'Quản lý chi nhánh', icon: <Building2 className="h-4 w-4 text-purple-400" /> },
        { key: 'staff', label: 'Tài khoản nhân viên', icon: <UsersIcon className="h-4 w-4 text-purple-400" /> },
        { key: 'roles', label: 'Quyền & vai trò', icon: <ShieldCheck className="h-4 w-4 text-purple-400" /> },
        { key: 'audit-logs', label: 'Nhật ký hoạt động', icon: <History className="h-4 w-4 text-purple-400" /> },
        { key: 'uploads', label: 'Quản lý tệp media', icon: <UploadCloud className="h-4 w-4 text-purple-400" /> },
        { key: 'email-logs', label: 'Nhật ký email', icon: <Mail className="h-4 w-4 text-purple-400" /> },
        { key: 'email-templates', label: 'Mẫu email', icon: <MailOpen className="h-4 w-4 text-purple-400" /> }
      ]
    }
  ];

  const menuPermissions: Record<string, { module: string; action: string }> = {
    dashboard: { module: 'dashboard', action: 'view' },
    users: { module: 'users', action: 'view' },
    movies: { module: 'movies', action: 'view' },
    showtimes: { module: 'showtimes', action: 'view' },
    toys: { module: 'toys', action: 'view' },
    posts: { module: 'posts', action: 'view' },
    tickets: { module: 'tickets', action: 'view' },
    vouchers: { module: 'vouchers', action: 'view' },
    transactions: { module: 'transactions', action: 'view' },
    'action-items': { module: 'transactions', action: 'view' },
    'ticket-check': { module: 'ticket_check', action: 'scan' },
    branches: { module: 'branches', action: 'view' },
    staff: { module: 'staff', action: 'view' },
    roles: { module: 'roles', action: 'view' },
    'audit-logs': { module: 'audit_logs', action: 'view' },
    uploads: { module: 'uploads', action: 'view' },
    'email-logs': { module: 'email_logs', action: 'view' },
    'email-templates': { module: 'email_logs', action: 'view' },
    settings: { module: 'settings', action: 'view' }
  };

  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };

  // Number of open items on "Việc cần xử lý" (unmatched transfers + orders + failed emails): the red sidebar alert
  const canSeeUnmatched = hasPermission('transactions', 'view');
  const [unmatchedCount, setUnmatchedCount] = useState(canSeeUnmatched ? last_action_items_count : 0);
  useEffect(() => {
    if (!canSeeUnmatched) {
      // Without the right there is no alert: a count kept from before (another role, same tab) is not shown
      last_action_items_count = 0;
      setUnmatchedCount(0);
      return;
    }
    let isCancelled = false;
    const refresh = async () => {
      try {
        const oData = await getActionItemsCountApi();
        if (isCancelled) return;
        last_action_items_count = Number(oData?.total || 0);
        setUnmatchedCount(last_action_items_count);
      } catch {
        // The alert is a helper: a failed count leaves the last value
      }
    };
    void refresh();
    const timerId = setInterval(refresh, UNMATCHED_COUNT_REFRESH_MS);
    window.addEventListener(UNMATCHED_TRANSFERS_CHANGED_EVENT, refresh);
    return () => {
      isCancelled = true;
      clearInterval(timerId);
      window.removeEventListener(UNMATCHED_TRANSFERS_CHANGED_EVENT, refresh);
    };
  }, [canSeeUnmatched]);

  // A "deleted" page (deleted-vouchers ...) lights up the menu item of its list (vouchers ...)
  const menuActive = String(active).replace(/^deleted-/, '');

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const group of menuGroups) {
      initial[group.id] = true;
    }
    return initial;
  });

  const toggleGroup = (groupId: string) => {
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const filteredGroups = useMemo(() => {

    return menuGroups
      .map((group) => {
        const visibleItems = group.items.filter((item) => {
          const perm = menuPermissions[item.key];
          const hasPerm = perm ? hasPermission(perm.module, perm.action) : true;
          const matchesSearch =
            text_matches(searchQuery, item.label, group.title);
          return hasPerm && matchesSearch;
        });

        return {
          ...group,
          items: visibleItems
        };
      })
      .filter((group) => group.items.length > 0);
  }, [permissions, isSuperAdmin, searchQuery]);

  function go(tab: Props['active']) {
    setActive(tab);
    setIsSidebarOpen(false);
    if (tab === 'vouchers') {
      navigate('/vouchers');
    } else if (tab === 'deleted-vouchers') {
      navigate('/deleted/vouchers');
    } else {
      const path = tab === 'ticket-check' ? 'ticket-check' : tab === 'audit-logs' ? 'audit-logs' : tab;
      navigate(`/${path}`);
    }
  }

  const showSidebar = filteredGroups.length > 0 || hasPermission('settings', 'view');
  const layoutClass = showSidebar
    ? `h-screen w-full overflow-hidden flex lg:grid ${
        isCollapsed ? 'lg:grid-cols-[76px_1fr]' : 'lg:grid-cols-[260px_1fr]'
      } transition-[grid-template-columns] duration-300 bg-slate-50`
    : 'h-screen w-full overflow-hidden flex flex-col bg-slate-50';

  const currentTabLabel = useMemo(() => {
    if (active === 'settings') return 'Cấu hình hệ thống';
    if (active === 'profile') return 'Hồ sơ cá nhân';
    // The "deleted" pages are not in the menu: name them after their list
    const deletedPageLabels: Record<string, string> = {
      'deleted-vouchers': 'Voucher đã xóa',
      'deleted-staff': 'Nhân viên đã xóa',
      'deleted-roles': 'Vai trò đã xóa',
      'deleted-movies': 'Phim đã xóa',
      'deleted-tickets': 'Gói vé đã xóa',
      'deleted-branches': 'Chi nhánh đã xóa'
    };
    if (deletedPageLabels[active as string]) return deletedPageLabels[active as string];
    for (const group of menuGroups) {
      const item = group.items.find((i) => i.key === active);
      if (item) return item.label;
    }
    return 'Bảng điều khiển';
  }, [active]);

  // Browser tab title follows the current admin page
  useEffect(() => {
    document.title = `${currentTabLabel} - Quản trị Cinesphere`;
  }, [currentTabLabel]);

  return (
    <div className={layoutClass}>
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 lg:hidden transition-all"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {showSidebar && (
        <aside
          className={`fixed inset-y-0 left-0 z-50 transform transition-all duration-300 ease-in-out lg:static lg:translate-x-0
        ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
        ${isCollapsed ? 'w-[260px] lg:w-[76px]' : 'w-[260px]'}
        bg-slate-950 border-r border-slate-800 text-slate-300 flex flex-col h-screen select-none shadow-2xl lg:shadow-none
      `}
        >
          <div className="flex-1 overflow-y-auto overflow-x-hidden p-3.5 scrollbar-thin scrollbar-thumb-slate-800 scrollbar-track-transparent">
            {/* Header with Logo and Collapse Toggle */}
            <div className="flex items-center justify-between mb-6 relative">
              <button
                className="absolute top-0 right-0 p-1 lg:hidden text-slate-400 hover:text-white transition-colors"
                aria-label="Đóng menu"
                onClick={() => setIsSidebarOpen(false)}
              >
                <X className="h-5 w-5" />
              </button>

              <div
                className={`flex items-center gap-3 ${
                  isRail ? 'lg:justify-center lg:w-full' : ''
                } cursor-pointer`}
                onClick={() => isRail && toggleCollapsed()}
              >
                <img src={iconCine} alt="CINESPHERE" className="h-9 w-auto shrink-0" />
                {!isRail && (
                  <div className="min-w-0 transition-opacity duration-200">
                    <div className="font-black tracking-widest text-sm text-white truncate">CINESPHERE</div>
                  </div>
                )}
              </div>
            </div>

            {/* Things staff must handle: one compact line (the menu item "Việc cần xử lý" carries the same red count,
                but its group may be folded). Click opens "Việc cần xử lý". */}
            {unmatchedCount > 0 && (
              <button
                type="button"
                onClick={() => go('action-items')}
                title={`${unmatchedCount} việc cần xử lý. Bấm để xem.`}
                className={`mb-4 flex w-full items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-left text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20 ${
                  isRail ? 'lg:justify-center lg:px-0' : ''
                }`}
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
                <span className={`truncate ${isRail ? 'lg:hidden' : ''}`}>{unmatchedCount} việc cần xử lý</span>
              </button>
            )}

            {/* Search Box / Search Icon */}
            {!isRail ? (
              <div className="mb-6">
                <div className="relative group">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 group-focus-within:text-blue-400 transition-colors" />
                  <input
                    type="search"
                    name="admin_sidebar_search_query"
                    id="admin_sidebar_search_query"
                    aria-label="Tìm kiếm menu"
                    placeholder="Tìm kiếm..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    autoComplete="off"
                    className="w-full bg-slate-900/50 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500/50 focus:bg-slate-900 focus:ring-1 focus:ring-blue-500/50 transition-all [&::-webkit-search-cancel-button]:hidden"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 text-sm"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="mb-4 flex justify-center">
                <TooltipProvider delayDuration={100}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={toggleCollapsed}
                        className="p-2.5 rounded-xl text-slate-500 hover:text-slate-200 hover:bg-slate-800/50 transition-colors"
                      >
                        <Search className="h-4 w-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="bg-slate-900 text-slate-200 border-slate-800">
                      Tìm kiếm menu
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            )}

            {/* Menu Groups */}
            <TooltipProvider delayDuration={150}>
              <div className={isRail ? 'space-y-3' : 'space-y-6'}>
                {filteredGroups.map((group, groupIdx) => {
                  const isOpen = openGroups[group.id] || searchQuery.trim() !== '';
                  return (
                    <div key={group.id} className="flex flex-col">
                      {!isRail ? (
                        <button
                          onClick={() => toggleGroup(group.id)}
                          className="w-full flex items-center justify-between px-1 mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 hover:text-slate-300 transition-colors group"
                        >
                          <span className="flex items-center gap-2">{group.title}</span>
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-600 group-hover:text-slate-400 transition-transform" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-slate-600 group-hover:text-slate-400 transition-transform" />
                          )}
                        </button>
                      ) : (
                        groupIdx > 0 && <div className="my-2 border-t border-slate-800/80" />
                      )}

                      {(!isRail ? isOpen : true) && (
                        <div className="space-y-1">
                          {group.items.map((item) => {
                            const isActive = menuActive === item.key;
                            const buttonContent = (
                              <button
                                key={item.key}
                                onClick={() => go(item.key)}
                                className={`w-full flex items-center ${
                                  isRail
                                    ? 'justify-center p-2.5 h-10 w-10 mx-auto'
                                    : 'gap-3 px-3 py-2.5'
                                } rounded-xl text-sm font-medium transition-all duration-200 text-left relative overflow-hidden group ${
                                  isActive
                                    ? 'text-blue-400 bg-blue-500/15 ring-1 ring-blue-500/30'
                                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                                }`}
                              >
                                {isActive && !isRail && (
                                  <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-blue-500 rounded-r-full" />
                                )}
                                <span
                                  className={`shrink-0 transition-colors ${
                                    isActive ? 'text-blue-400' : 'text-slate-500 group-hover:text-slate-300'
                                  }`}
                                >
                                  {item.icon}
                                </span>
                                {!isRail && <span className="truncate flex-1">{item.label}</span>}
                                {item.key === 'action-items' && unmatchedCount > 0 && (
                                  <span
                                    className={`rounded-full bg-red-500 text-[10px] font-bold text-white ${
                                      isRail ? 'absolute right-0.5 top-0.5 h-4 min-w-4 px-1 leading-4' : 'px-2 py-0.5'
                                    }`}
                                  >
                                    {unmatchedCount}
                                  </span>
                                )}
                              </button>
                            );

                            if (isRail) {
                              return (
                                <Tooltip key={item.key}>
                                  <TooltipTrigger asChild>{buttonContent}</TooltipTrigger>
                                  <TooltipContent
                                    side="right"
                                    className="bg-slate-900 text-slate-100 border-slate-800 font-medium z-50 shadow-xl"
                                  >
                                    {item.label}
                                  </TooltipContent>
                                </Tooltip>
                              );
                            }

                            return buttonContent;
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </TooltipProvider>
          </div>

          {/* Bottom Settings Button */}
          <div className="p-3 border-t border-slate-800/80 bg-slate-950 shrink-0">
            {hasPermission('settings', 'view') &&
              (isRail ? (
                <TooltipProvider delayDuration={150}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => go('settings')}
                        className={`w-10 h-10 mx-auto flex items-center justify-center rounded-xl text-sm font-medium transition-all duration-200 ${
                          active === 'settings'
                            ? 'text-blue-400 bg-blue-500/15 ring-1 ring-blue-500/30'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                        }`}
                      >
                        <Settings
                          className={`h-4 w-4 ${active === 'settings' ? 'text-blue-400' : 'text-slate-500'}`}
                        />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent
                      side="right"
                      className="bg-slate-900 text-slate-100 border-slate-800 font-medium z-50 shadow-xl"
                    >
                      Cấu hình hệ thống
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : (
                <button
                  onClick={() => go('settings')}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                    active === 'settings'
                      ? 'text-blue-400 bg-blue-500/10'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                  }`}
                >
                  <Settings className={`h-4 w-4 ${active === 'settings' ? 'text-blue-400' : 'text-slate-500'}`} />
                  <span>Cấu hình hệ thống</span>
                </button>
              ))}
          </div>
        </aside>
      )}

      <main className="flex-1 flex flex-col h-screen min-w-0 overflow-hidden relative">
        {/* Desktop Topbar */}
        <header className="hidden lg:flex h-16 shrink-0 bg-white/80 backdrop-blur-xl border-b border-slate-200/60 sticky top-0 z-30 px-6 items-center justify-between shadow-sm/50">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleCollapsed}
              className="text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl h-9 w-9"
              title={isCollapsed ? 'Mở rộng menu' : 'Thu gọn menu (chỉ hiện biểu tượng)'}
            >
              {isCollapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
            </Button>
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <LayoutDashboard className="h-4 w-4 text-slate-400" />
              <span className="text-slate-300">/</span>
              <span className="font-semibold text-slate-800">{currentTabLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="h-6 w-px bg-slate-200" />
            <AccountMenu staffName={staffName} staffEmail={staffEmail} onProfile={() => go('profile')}>
              <button
                type="button"
                className="flex items-center gap-3 group hover:bg-slate-50 px-2 py-1.5 rounded-xl transition-colors border border-transparent hover:border-slate-200 data-[state=open]:border-slate-200 data-[state=open]:bg-slate-50"
              >
                <div className="flex flex-col items-end">
                  <span className="text-sm font-bold text-slate-800 group-hover:text-blue-600 transition-colors">
                    {staffName}
                  </span>
                  {isRoleLoading ? (
                    <Skeleton className="mt-0.5 h-4 w-20 rounded" />
                  ) : (
                    <span
                      className="max-w-[180px] truncate text-[10px] font-bold uppercase tracking-wider text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded"
                      title={roleLabel}
                    >
                      {roleLabel}
                    </span>
                  )}
                </div>
                <div className="h-9 w-9 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-sm font-bold text-white uppercase shadow-md border border-white/20">
                  {staffName?.charAt(0) || 'N'}
                </div>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>
            </AccountMenu>
          </div>
        </header>

        {/* Mobile Topbar */}
        <div className="lg:hidden shrink-0 w-full bg-white/80 backdrop-blur-xl border-b border-slate-200/60 p-4 flex items-center justify-between sticky top-0 z-30 shadow-sm/50">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" title="Mở menu" onClick={() => setIsSidebarOpen(true)} className="rounded-xl">
              <Menu className="h-6 w-6 text-slate-700" />
            </Button>
            <span className="font-bold text-slate-800 text-sm">{currentTabLabel}</span>
          </div>
          <div className="flex items-center gap-3">
            <AccountMenu staffName={staffName} staffEmail={staffEmail} onProfile={() => go('profile')}>
              <button
                type="button"
                aria-label="Tài khoản"
                className="h-8 w-8 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-xs font-bold text-white uppercase shadow-sm"
              >
                {staffName?.charAt(0) || 'N'}
              </button>
            </AccountMenu>
          </div>
        </div>

        {/* Main Content Area */}
        <div className={`p-4 md:p-6 overflow-y-auto flex-1 bg-slate-50/50 ${contentClassName || ''}`}>
          <div className={fullWidth ? 'w-full' : 'max-w-8xl mx-auto w-full'}>{children}</div>
        </div>
      </main>
    </div>
  );
}

// The account menu of the top bar (name and avatar): "Hồ sơ cá nhân" and "Đăng xuất", the one place to sign out
function AccountMenu({
  staffName,
  staffEmail,
  onProfile,
  children
}: {
  staffName?: string;
  staffEmail?: string;
  onProfile: () => void;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-56 rounded-xl">
        <DropdownMenuLabel className="font-normal">
          <div className="truncate text-sm font-semibold text-slate-800">{staffName}</div>
          {staffEmail && staffEmail !== staffName && <div className="truncate text-xs text-slate-500">{staffEmail}</div>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onProfile} className="cursor-pointer gap-2">
          <User className="h-4 w-4" />
          Hồ sơ cá nhân
        </DropdownMenuItem>
        <DropdownMenuItem
          // Real sign-out for every page. The page's own handleLogout prop only cleared part of the session.
          onSelect={() => void performLogout()}
          className="cursor-pointer gap-2 text-rose-600 focus:bg-rose-50 focus:text-rose-700"
        >
          <LogOut className="h-4 w-4" />
          Đăng xuất
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
