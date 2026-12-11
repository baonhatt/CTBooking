import { useCallback, useEffect, useRef, useState } from 'react';
import AdminLayout from '@/admin/layouts/AdminLayout';
import VouchersContent, { VOUCHER_FILTER_DEFAULTS, voucher_api_filters } from '@/components/admin/content/VouchersContent';
import { listDeletedVouchersApi, deleteVoucherApi, restoreVoucherApi } from '@/lib/api';
import { useStaffStore } from '@/store/staffStore';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
import { useNavigate } from 'react-router-dom';
import { notify } from '@/components/admin/common/notify';

interface VoucherItem {
  id: number;
  code: string;
  name: string;
  description?: string;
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

export default function DeletedVouchersPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);

  const [activeTab, setActiveTab] = useState('deleted-vouchers');
  const [vouchers, setVouchers] = useState<VoucherItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editData, setEditData] = useState<any>(null);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  // Every staff member gets their branches here (the list was empty without the "Chi nhánh – Xem" right)
  const branchOptions = useBranchOptions();
  // The same filter names as the voucher list; this list reads q, scope and branch
  const list = useListFilters({ key: 'deleted_vouchers', defaults: VOUCHER_FILTER_DEFAULTS, remember: ['scope', 'branch'] });
  const { filters, page, pageSize } = list;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const lastRequest = useRef(0);

  const handleRefresh = useCallback(async () => {
    const requestNo = ++lastRequest.current;
    setIsLoading(true);
    try {
      const { items, total } = await listDeletedVouchersApi({ page, pageSize, ...voucher_api_filters(filters, true) });
      if (requestNo !== lastRequest.current) return;
      setVouchers(items || []);
      setTotal(total ?? 0);
    } catch (err: any) {
      if (requestNo === lastRequest.current) notify.error(err, 'Không thể tải danh sách voucher đã xóa');
    } finally {
      if (requestNo === lastRequest.current) setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    handleRefresh();
  }, [handleRefresh]);

  const openEdit = (voucher: VoucherItem) => {
    setEditData({ ...voucher });
    setIsEditOpen(true);
  };

  const handleRestore = (voucher: VoucherItem) => {
    restoreVoucherApi(voucher.id)
      .then(() => {
        notify.restored('voucher');
        handleRefresh();
      })
      .catch((err) => notify.error(err, 'Không thể khôi phục voucher'));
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
        onCreate={() => navigate('/vouchers')}
        onEdit={(data) => openEdit(data)}
        onRefresh={handleRefresh}
        isEditOpen={isEditOpen}
        setIsEditOpen={setIsEditOpen}
        editData={editData}
        setEditData={setEditData}
        deleteVoucherApi={deleteVoucherApi as any}
        restoreVoucherApi={restoreVoucherApi as any}
        isLoading={isLoading}
        isDeletedView={true}
        onRestore={handleRestore}
      />
    </AdminLayout>
  );
}
