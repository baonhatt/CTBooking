import AdminLayout from '@/admin/layouts/AdminLayout';
import UsersContent from '@/components/admin/content/UsersContent';
import { useMemo, useState, useEffect, useCallback } from 'react';
import { getUsers } from '@/lib/api';
import { useStaffStore } from '@/store/staffStore';
import { useNavigate } from 'react-router-dom';
import { useListFilters } from '@/components/admin/common/useListFilters';

// The filters of the customer list, with their "show everything" value. They live in the address bar.
export const USER_FILTER_DEFAULTS = {
  q: '',
  // '' / 'active' / 'inactive'
  status: '',
  // '' / 'yes' / 'no' (has ordered at least once)
  has_bookings: '',
  // Column title clicked last; '' = newest account first
  sort: '',
  dir: 'desc'
};
export type UserFilters = typeof USER_FILTER_DEFAULTS;

// One row of the API list, in the shape the table uses
const mapUserRow = (u: any) => ({
  id: String(u.id),
  fullname: u.fullname,
  email: u.email,
  phone: u.phone,
  is_active: u.is_active,
  total_bookings: u.total_bookings,
  // money of the paid orders ("Tổng chi")
  total_spent: Number(u.total_spent || 0),
  last_booking_at: u.last_booking_at,
  created_at: new Date(u.created_at)
});

export default function UsersPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const [activeTab, setActiveTab] = useState('users');
  const [users, setUsers] = useState<any[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  const list = useListFilters({ key: 'users', defaults: USER_FILTER_DEFAULTS, remember: ['status', 'has_bookings', 'sort', 'dir'] });
  const { filters, page, pageSize } = list;

  const loadUsers = useCallback(async () => {
    try {
      setIsLoading(true);
      const { items, total } = await getUsers({
        page,
        pageSize,
        q: filters.q,
        status: filters.status,
        has_bookings: filters.has_bookings,
        sort: filters.sort || undefined,
        dir: filters.sort ? (filters.dir as 'asc' | 'desc') : undefined
      });
      setUsers(items.map(mapUserRow));
      setTotalUsers(total);
    } catch (err) {
      console.error('Lỗi load users:', err);
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const usersTotalPages = useMemo(() => Math.max(1, Math.ceil(totalUsers / pageSize)), [totalUsers, pageSize]);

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
      <UsersContent
        data={users}
        totalPages={usersTotalPages}
        list={list}
        usersLength={totalUsers}
        onRefresh={loadUsers}
        isLoading={isLoading}
      />
    </AdminLayout>
  );
}
