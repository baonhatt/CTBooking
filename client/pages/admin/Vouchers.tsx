import { useCallback, useEffect, useRef, useState } from 'react';
import AdminLayout from '@/admin/layouts/AdminLayout';
import VouchersContent, { VOUCHER_FILTER_DEFAULTS, voucher_api_filters } from '@/components/admin/content/VouchersContent';
import { listVouchersApi, deleteVoucherApi, restoreVoucherApi } from '@/lib/api';
import { useStaffStore } from '@/store/staffStore';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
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

// The localStorage key of the filters before they moved to the address bar (it also kept the page): removed once
const OLD_FILTERS_STORAGE_KEY = 'admin_vouchers_filters';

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

  const [activeTab, setActiveTab] = useState('vouchers');
  const [vouchers, setVouchers] = useState<VoucherItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editData, setEditData] = useState<any>(null);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  const branchOptions = useBranchOptions();
  const list = useListFilters({
    key: 'vouchers',
    defaults: VOUCHER_FILTER_DEFAULTS,
    remember: ['status', 'scope', 'branch', 'sale_staff', 'sort', 'dir']
  });
  const { filters, page, pageSize } = list;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // Only the answer of the last request is shown (typing in the search sends several)
  const lastRequest = useRef(0);

  useEffect(() => {
    try {
      localStorage.removeItem(OLD_FILTERS_STORAGE_KEY);
    } catch {
      // Storage blocked: nothing to clean
    }
  }, []);

  const handleRefresh = useCallback(async () => {
    const requestNo = ++lastRequest.current;
    setIsLoading(true);
    try {
      const { items, total } = await listVouchersApi({ page, pageSize, ...voucher_api_filters(filters, false) });
      if (requestNo !== lastRequest.current) return;
      setVouchers(items || []);
      setTotal(total ?? 0);
    } catch (err: any) {
      if (requestNo === lastRequest.current) notify.error(err, 'Không thể tải danh sách voucher');
    } finally {
      if (requestNo === lastRequest.current) setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    handleRefresh();
  }, [handleRefresh]);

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
      // A Super Admin starts with every branch; a branch staff member with the branch being filtered, else their own
      ...(staff?.isSuperAdmin
        ? listed_branches_scope(branchOptions.branches)
        : filters.branch
          ? { all_branches: false, branch_ids: [Number(filters.branch)] }
          : default_branch_scope(false, staffBranchIds)),
      is_active: true
    });
    setIsEditOpen(true);
  };

  const openEdit = (voucher: VoucherItem) => {
    setEditData({ ...voucher });
    setIsEditOpen(true);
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
        total={total}
        list={list}
        branchOptions={branchOptions}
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
        isDeletedView={false}
        onDelete={handleDelete}
        onRestore={handleRestore}
      />
    </AdminLayout>
  );
}
