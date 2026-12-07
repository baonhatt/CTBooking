import React, { useEffect, useState } from 'react';
import AdminLayout from '@/admin/layouts/AdminLayout';
import VouchersContent from '@/components/admin/content/VouchersContent';
import {
  listVouchersApi,
  deleteVoucherApi,
  restoreVoucherApi,
  getAdminBranchOptions,
  type VoucherListFilters
} from '@/lib/api';
import { useStaffPermission } from '@/hooks/useStaffPermission';
import { useStaffStore } from '@/store/staffStore';
import { useNavigate } from 'react-router-dom';
import { notify } from '@/components/admin/common/notify';
import { default_branch_scope, listed_branches_scope } from '@/lib/branch-scope';

interface VoucherItem {
  id: number;
  code: string;
  name: string;
  description?: string;
  note?: string;
  sale_staff_id?: number | null;
  sale_name?: string | null;
  sale_email?: string | null;
  total_revenue?: number;
  scope?: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  max_discount?: number | null;
  min_order_value?: number | null;
  usage_limit?: number | null;
  per_user_limit?: number;
  used_count?: number;
  redemption_total_count?: number;
  valid_from?: string | null;
  valid_until?: string | null;
  // all_packages = every package; otherwise the packages in package_ids
  all_packages?: boolean;
  package_ids?: number[];
  all_branches?: boolean;
  branch_ids?: number[];
  is_active?: boolean;
  is_deleted?: boolean;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  created_by_staff_name?: string;
  updated_by_staff_name?: string;
  recent_redemptions?: any[];
}

const generateRandomCode = () => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let s = '';
  for (let i = 0; i < 6; i++) {
    s += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return s;
};

export default function VouchersPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const staffBranchIds = useStaffStore((state) => state.branchIds);
  const clearStaff = useStaffStore((state) => state.clearStaff);

  const getInitialFilters = () => {
    try {
      const raw = localStorage.getItem('admin_vouchers_filters');
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  };

  const initialFilters = getInitialFilters();

  const [activeTab, setActiveTab] = useState('vouchers');
  const [vouchers, setVouchers] = useState<VoucherItem[]>([]);
  const [page, setPage] = useState(initialFilters.page || 1);
  const pageSize = 10;
  const [total, setTotal] = useState(0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const [scopeFilter, setScopeFilter] = useState<VoucherListFilters['scope']>(initialFilters.scopeFilter || 'all');
  const [searchText, setSearchText] = useState<string>(initialFilters.searchText || '');
  const [selectedSaleId, setSelectedSaleId] = useState<string | number>(initialFilters.selectedSaleId || 'all');
  const [statusFilter, setStatusFilter] = useState<string>(initialFilters.statusFilter || 'all');
  // Newest first until a column header is clicked
  const [sortBy, setSortBy] = useState<string>(initialFilters.sortBy || 'created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initialFilters.sortDir === 'asc' ? 'asc' : 'desc');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editData, setEditData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showActiveOnly, setShowActiveOnly] = useState(initialFilters.showActiveOnly ?? true);
  const canViewBranches = useStaffPermission('branches', 'view');
  const [selectedBranchId, setSelectedBranchId] = useState<number | 'all' | null>(() => {
    if (initialFilters.branchId !== undefined) return initialFilters.branchId;
    if (staff?.isSuperAdmin) return 'all';
    return null;
  });
  const [branches, setBranches] = useState<any[]>([]);

  // Load branches accessible by staff (always, not just canViewBranches)
  useEffect(() => {
    (async () => {
      try {
        const { items } = await getAdminBranchOptions({ includeInactive: true });
        setBranches(items || []);

        // If not superadmin, auto-select first branch when no valid branch is set
        if (!staff?.isSuperAdmin && items && items.length > 0) {
          const hasValidSelection =
            selectedBranchId !== null &&
            selectedBranchId !== 'all' &&
            items.some((b: any) => b.id === selectedBranchId);
          if (!hasValidSelection) {
            setSelectedBranchId(items[0].id);
          }
        }
      } catch (error) {
        console.error('Error loading branches:', error);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff]);

  const handleRefresh = async () => {
    setIsLoading(true);
    try {
      const { items, total } = await listVouchersApi({
        page,
        pageSize,
        q: searchText || undefined,
        scope: scopeFilter,
        is_active: showActiveOnly ? 'true' : 'all',
        branch_id: (selectedBranchId as any) === 'all' || !selectedBranchId ? undefined : (selectedBranchId as any),
        sale_staff_id: selectedSaleId === 'all' ? undefined : selectedSaleId,
        status: statusFilter === 'all' ? undefined : statusFilter,
        sort_by: sortBy,
        sort_dir: sortDir
      } as any);
      setVouchers(items || []);
      setTotal(total ?? 0);
    } catch (err: any) {
      notify.error(err, 'Không thể tải danh sách voucher');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    handleRefresh();
  }, [page, showActiveOnly, selectedBranchId, scopeFilter, searchText, selectedSaleId, statusFilter, sortBy, sortDir]);

  useEffect(() => {
    try {
      const state = {
        page,
        showActiveOnly,
        branchId: selectedBranchId,
        scopeFilter,
        searchText,
        selectedSaleId,
        statusFilter,
        sortBy,
        sortDir
      };
      localStorage.setItem('admin_vouchers_filters', JSON.stringify(state));
    } catch {}
  }, [page, showActiveOnly, selectedBranchId, scopeFilter, searchText, selectedSaleId, statusFilter, sortBy, sortDir]);

  const getTodayStartIso = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  };

  const getTodayEndIso = () => {
    const d = new Date();
    d.setHours(23, 59, 59, 999);
    return d.toISOString();
  };

  const openCreate = () => {
    setEditData({
      id: 0,
      code: generateRandomCode(),
      name: '',
      description: '',
      note: '',
      sale_staff_id: null,
      sale_name: null,
      sale_email: null,
      scope: 'all',
      discount_type: 'percent',
      discount_value: 10,
      max_discount: null,
      min_order_value: 0,
      usage_limit: null,
      per_user_limit: 1,
      valid_from: getTodayStartIso(),
      valid_until: getTodayEndIso(),
      all_packages: true,
      package_ids: [],
      // A Super Admin starts with every branch; a branch staff member with the branch being viewed, else their own
      ...(staff?.isSuperAdmin
        ? listed_branches_scope(branches)
        : selectedBranchId && selectedBranchId !== 'all'
          ? { all_branches: false, branch_ids: [Number(selectedBranchId)] }
          : default_branch_scope(false, staffBranchIds)),
      is_active: true
    });
    setIsEditOpen(true);
  };

  const openEdit = (voucher: VoucherItem) => {
    setEditData({ ...voucher });
    setIsEditOpen(true);
  };

  // Clicking the sorted column flips the direction; a new column starts newest/highest first (A-Z for text)
  const handleSortChange = (sortKey: string) => {
    if (sortKey === sortBy) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(sortKey);
      setSortDir(sortKey === 'code' || sortKey === 'name' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const handleDelete = (voucher: VoucherItem) => {
    deleteVoucherApi(voucher.id)
      .then(() => {
        notify.deleted('voucher');
        handleRefresh();
      })
      .catch((err) => notify.error(err, 'Xóa thất bại'));
  };

  const handleRestore = (voucher: VoucherItem) => {
    restoreVoucherApi(voucher.id)
      .then(() => {
        notify.restored('voucher');
        handleRefresh();
      })
      .catch((err) => notify.error(err, 'Khôi phục thất bại'));
  };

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
      <VouchersContent
        data={vouchers}
        totalPages={totalPages}
        currentPage={page}
        setPage={setPage}
        onCreate={openCreate}
        onEdit={(data) => openEdit(data)}
        onRefresh={handleRefresh}
        isEditOpen={isEditOpen}
        setIsEditOpen={setIsEditOpen}
        editData={editData}
        setEditData={setEditData}
        deleteVoucherApi={deleteVoucherApi as any}
        restoreVoucherApi={restoreVoucherApi as any}
        isLoading={isLoading}
        showActiveOnly={showActiveOnly}
        setShowActiveOnly={setShowActiveOnly}
        scopeFilter={scopeFilter}
        setScopeFilter={setScopeFilter}
        branches={branches}
        selectedBranchId={selectedBranchId}
        setSelectedBranchId={setSelectedBranchId}
        searchText={searchText}
        setSearchText={(s) => {
          setSearchText(s);
          setPage(1);
        }}
        selectedSaleId={selectedSaleId}
        setSelectedSaleId={(s) => {
          setSelectedSaleId(s);
          setPage(1);
        }}
        statusFilter={statusFilter}
        setStatusFilter={(status) => {
          setStatusFilter(status);
          setPage(1);
        }}
        sortBy={sortBy}
        sortDir={sortDir}
        onSortChange={handleSortChange}
        isDeletedView={false}
        onDelete={handleDelete}
        onRestore={handleRestore}
      />
    </AdminLayout>
  );
}
