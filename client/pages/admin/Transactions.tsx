import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getTransactions } from '@/lib/api';
import AdminLayout from '@/admin/layouts/AdminLayout';
import TransactionsContent, { transaction_api_filters } from '@/components/admin/content/TransactionsContent';
import { useStaffStore } from '@/store/staffStore';
import { useNavigate } from 'react-router-dom';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { useBranchOptions } from '@/components/admin/common/BranchFilterSelect';

// The filters of the order list, with their "show everything" value. They live in the address bar, and other screens
// link here with them: ?q= (customer, voucher, action items), ?use_state=expiring&status=paid (dashboard "Vé sắp quá hạn").
export const TRANSACTION_FILTER_DEFAULTS = {
  // Booking code, transfer text (CS…), phone, email, voucher code
  q: '',
  // '' / pending / paid / cancelled (cancelled or failed) / expired
  status: '',
  // '' / movie / vr (VR and combo orders) / combo
  type: '',
  // Branch id; '' = every branch (every branch of mine for scoped staff)
  branch: '',
  // Which date "Từ – Đến" reads: created / paid
  date_field: 'created',
  // yyyy-mm-dd, Vietnam days, both ends included
  from: '',
  to: '',
  // Ticket state: '' / unused / used / expired / expiring
  use_state: '',
  // Column title clicked last; '' = newest order first
  sort: '',
  dir: 'desc'
};
export type TransactionListFilters = typeof TRANSACTION_FILTER_DEFAULTS;

// The localStorage key of the filters before they moved to the address bar (it also kept the page): removed once
const OLD_FILTERS_STORAGE_KEY = 'admin_transactions_filters';

// One row of the API list, in the shape the table and the Excel export use
const mapTransactionRow = (t: any) => ({
  id: String(t.id),
  booking_code: t.booking_code,
  real_booking_code: t.real_booking_code || null,
  email: t.email,
  userName: t.userName,
  // false = a guest order (no account); undefined from an older API, then no badge
  has_account: typeof t.has_account === 'boolean' ? t.has_account : undefined,
  phone: t.phone,
  items: Array.isArray(t.items) ? t.items : [],
  ticketCount: t.ticketCount,
  totalPrice: t.totalPrice,
  originalTotalPrice: t.originalTotalPrice,
  voucher_code: t.voucher_code,
  voucher_discount_amount: t.voucher_discount_amount,
  sale_name: t.sale_name,
  sale_email: t.sale_email,
  paymentMethod: t.paymentMethod,
  paymentStatus: t.paymentStatus,
  is_used: t.is_used,
  expired: t.expired,
  createdAt: new Date(t.createdAt),
  paidAt: t.paidAt ? new Date(t.paidAt) : null,
  updatedAt: t.updatedAt ? new Date(t.updatedAt) : null,
  branch_id: t.branch_id,
  booking_type: t.booking_type || 'movie'
});

export default function TransactionsPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const [activeTab, setActiveTab] = useState('transactions');
  const [transactions, setTransactions] = useState<any[]>([]);
  const [totalTransactions, setTotalTransactions] = useState(0);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  const branchOptions = useBranchOptions();
  const list = useListFilters({
    key: 'transactions',
    defaults: TRANSACTION_FILTER_DEFAULTS,
    remember: ['status', 'type', 'branch', 'date_field', 'sort', 'dir']
  });
  const { filters, page, pageSize } = list;
  // Only the answer of the last request is shown (typing in the search sends several)
  const lastRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      localStorage.removeItem(OLD_FILTERS_STORAGE_KEY);
    } catch {
      // Storage blocked: nothing to clean
    }
  }, []);

  const fetchTransactions = useCallback(async () => {
    lastRequest.current?.abort();
    const controller = new AbortController();
    lastRequest.current = controller;
    try {
      setIsLoading(true);
      const { items, total } = await getTransactions({ page, pageSize, ...transaction_api_filters(filters), signal: controller.signal });
      setTransactions(items.map(mapTransactionRow));
      setTotalTransactions(total);
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
      console.error('Lỗi tải danh sách đơn:', error);
    } finally {
      if (lastRequest.current === controller) setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  const txTotalPages = useMemo(() => Math.max(1, Math.ceil(totalTransactions / pageSize)), [totalTransactions, pageSize]);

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
      <TransactionsContent
        data={transactions}
        totalPages={txTotalPages}
        list={list}
        transactionsLength={totalTransactions}
        onRefresh={fetchTransactions}
        branchOptions={branchOptions}
        isLoading={isLoading}
      />
    </AdminLayout>
  );
}
