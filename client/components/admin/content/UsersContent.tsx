import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { getUserById, setUserActive } from '@/lib/api';
import type { AdminUserDetail, AdminUserRecentBooking } from '@/lib/api/users';
import { orderItemName, orderItemsOf } from '@/lib/order-items';
import { User, Copy, Lock, LockOpen } from 'lucide-react';
import { formatVnDateTime, formatVnDate, formatVnd } from '@/lib/format';
import { useHasStaffPermission } from '@/hooks/useStaffPermission';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton, InlineLoading } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { CodeText } from '@/components/admin/common/CodeText';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_TEXT,
  ADMIN_COL_TEXT,
  ADMIN_COL_NUM,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { AdminFilterBar, FilterSearch, FilterSelect } from '@/components/admin/common/AdminFilterBar';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import type { ListFilters } from '@/components/admin/common/useListFilters';
import type { UserFilters } from '@/pages/admin/Users';

interface Props {
  data: any[];
  totalPages: number;
  // Filters, page and page size, kept in the address bar
  list: ListFilters<UserFilters>;
  usersLength: number;
  onRefresh: () => void;
  isLoading?: boolean;
}

// The customer a lock / unlock confirmation is about
interface LockTarget {
  id: number;
  fullname: string;
  // true = the account is locked now, so the confirmation unlocks it
  is_locked: boolean;
}

const GENDER_LABELS: Record<string, string> = { male: 'Nam', female: 'Nữ', other: 'Khác' };

const LOCK_REASON_MAX_LENGTH = 500;

// The same words as the staff list ("Đang hoạt động" / "Đã khóa")
const STATUS_OPTIONS = [
  { value: '', label: 'Mọi trạng thái' },
  { value: 'active', label: 'Đang hoạt động' },
  { value: 'inactive', label: 'Đã khóa' }
];

// The server counts every order here, paid or not (server/routes/admin/users.ts has_bookings), the same orders as the
// "Lượt đặt" and "Đặt gần nhất" columns, so "yes" says so
const HAS_BOOKINGS_OPTIONS = [
  { value: '', label: 'Mọi lịch sử đặt vé' },
  { value: 'yes', label: 'Có đơn (kể cả chưa thanh toán)' },
  { value: 'no', label: 'Chưa đặt vé lần nào' }
];

// The first click on a number or date column shows the largest / newest first
const SORT_FIRST_DIR: Record<string, SortDir> = {
  fullname: 'asc',
  total_bookings: 'desc',
  total_spent: 'desc',
  last_booking_at: 'desc',
  created_at: 'desc'
};

const LOCK_BUTTON_CLASS =
  'inline-flex h-10 items-center gap-2 rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-600 transition-all hover:bg-red-50';

const UNLOCK_BUTTON_CLASS =
  'inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 text-sm font-semibold text-emerald-600 transition-all hover:bg-emerald-50';

// How a customer signs in, keyed by the stored login_type in lower case (the detail names it when it is not Email)
// The e-mail column never grows past this width: a long address is cut with "…" (full address on hover and in the detail)
const EMAIL_CELL_MAX_WIDTH = 'max-w-[13rem]';
// A domain up to this length stays whole after the cut name ("zz-khach-co-dia…@example.com"); longer ones are cut at the end
const EMAIL_KEEP_DOMAIN_UP_TO = 24;

/** One line of e-mail in the customer table: the name part is cut first, so the @domain stays readable */
function EmailInCell({ email }: { email?: string | null }) {
  const address = String(email || '');
  const at = address.lastIndexOf('@');
  const domain = at > 0 ? address.slice(at) : '';
  if (!domain || domain.length > EMAIL_KEEP_DOMAIN_UP_TO) {
    return (
      <span className={`block truncate text-sm font-medium text-slate-700 ${EMAIL_CELL_MAX_WIDTH}`} title={address}>
        {address}
      </span>
    );
  }
  return (
    <span className={`flex min-w-0 text-sm font-medium text-slate-700 ${EMAIL_CELL_MAX_WIDTH}`} title={address}>
      <span className="truncate">{address.slice(0, at)}</span>
      <span className="shrink-0">{domain}</span>
    </span>
  );
}

const LOGIN_TYPE_LABELS: Record<string, string> = { email: 'Email', google: 'Google' };

/** "Email" / "Google" for a stored login_type in any case; an unknown value is shown as stored, no value reads "Email". */
const getLoginTypeLabel = (loginType?: string) => {
  const stored = String(loginType || 'email').trim();
  return LOGIN_TYPE_LABELS[stored.toLowerCase()] || stored;
};

// One cell of the account info grid: the label above its value
function InfoCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <div className="mt-0.5 break-words text-sm font-medium text-slate-900">{children}</div>
    </div>
  );
}

/** "VÉ XEM PHIM 1 NGƯỜI ×1, VR 1 ×2": the packages of a recent order on one line, read from the order's lines */
function recentBookingPackagesText(booking: AdminUserRecentBooking): string {
  const lines = orderItemsOf(booking);
  if (lines.length === 0) return 'Không có chi tiết gói vé';
  return lines.map((line) => `${orderItemName(line)} ×${Number(line.quantity || 0)}`).join(', ');
}

// A boxed number of the booking statistics
function StatTile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className={`${ADMIN_CARD} p-4`}>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-bold text-slate-900">{value}</p>
    </div>
  );
}

export default function UsersContent({
  data,
  totalPages,
  list,
  usersLength,
  onRefresh,
  isLoading = false
}: Props) {
  const hasPermission = useHasStaffPermission();
  const canLock = hasPermission('users', 'lock');
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [userDetails, setUserDetails] = useState<AdminUserDetail | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [lockTarget, setLockTarget] = useState<LockTarget | null>(null);
  const [lockReason, setLockReason] = useState('');
  const [isLockBusy, setIsLockBusy] = useState(false);
  const { filters, setFilter, setFilters } = list;

  useEffect(() => {
    if (isDetailsOpen && selectedUserId) {
      (async () => {
        try {
          setIsLoadingDetails(true);
          setDetailsError(null);
          const details = await getUserById(selectedUserId);
          setUserDetails(details);
        } catch (err) {
          setDetailsError('Không tải được thông tin khách hàng');
          console.error('Lỗi load user details:', err);
        } finally {
          setIsLoadingDetails(false);
        }
      })();
    }
  }, [isDetailsOpen, selectedUserId]);

  const copyText = async (text: string, what: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      notify.copied(what);
    } catch {
      notify.error('Không sao chép được, hãy bôi đen và sao chép thủ công');
    }
  };

  const handleViewDetails = (userId: number) => {
    if (!hasPermission('users', 'view_detail')) return;
    setUserDetails(null);
    // Loading from the first frame, else "Không tìm thấy khách hàng" shows until the fetch effect starts
    setIsLoadingDetails(true);
    setDetailsError(null);
    setSelectedUserId(userId);
    setIsDetailsOpen(true);
  };

  // Only closes: the customer stays on screen while the dialog fades out (clearing it here flashed "Không tìm thấy
  // khách hàng" during the fade). Opening a customer clears the previous one first.
  const handleCloseDetails = () => {
    setIsDetailsOpen(false);
  };

  const openLockConfirm = (target: LockTarget) => {
    setLockReason('');
    setLockTarget(target);
  };

  const handleConfirmLock = async () => {
    if (!lockTarget) return;
    const willBeActive = lockTarget.is_locked;
    setIsLockBusy(true);
    try {
      await setUserActive(lockTarget.id, willBeActive, willBeActive ? '' : lockReason.trim());
      notify.success(willBeActive ? 'Đã mở khóa tài khoản' : 'Đã khóa tài khoản');
      // Keep the open detail modal in step with the list
      setUserDetails((current) => (current && current.id === lockTarget.id ? { ...current, is_active: willBeActive } : current));
      setLockTarget(null);
      onRefresh();
    } catch (err) {
      notify.error(err);
    } finally {
      setIsLockBusy(false);
    }
  };

  // Sorting is not a filter: "Bỏ lọc" keeps it
  const hasFilter = Boolean(filters.q || filters.status || filters.has_bookings);
  const userCountText = hasFilter ? `${usersLength} khách khớp bộ lọc` : `Tổng cộng ${usersLength} khách hàng`;
  const filterCount = [filters.q, filters.status, filters.has_bookings].filter(Boolean).length;
  const clear_filters = () => setFilters({ q: '', status: '', has_bookings: '' });

  const sort_by = (column: string) => {
    const current = { sort: filters.sort || 'created_at', dir: (filters.dir as SortDir) || 'desc' };
    const next = next_sort(current, column, SORT_FIRST_DIR[column] || 'asc');
    setFilters({ sort: next.sort === 'created_at' && next.dir === 'desc' ? '' : next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort || 'created_at', dir: (filters.dir as SortDir) || 'desc', onSort: sort_by };

  // TOOLBAR
  const renderToolbar = () => (
    <AdminFilterBar
      summary={hasFilter ? loading_count_text(isLoading, usersLength, `${usersLength} kết quả`) : undefined}
      activeCount={filterCount}
      onClear={clear_filters}
    >
      <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên, email hoặc số điện thoại" />
      <FilterSelect label="Trạng thái tài khoản" value={filters.status} onChange={(value) => setFilter('status', value)} options={STATUS_OPTIONS} />
      <FilterSelect
        label="Lịch sử đặt vé"
        value={filters.has_bookings}
        onChange={(value) => setFilter('has_bookings', value)}
        options={HAS_BOOKINGS_OPTIONS}
        widthClass="w-48"
      />
    </AdminFilterBar>
  );

  // TABLE
  const renderRowActions = (u: any) => (
    <RowActions>
      {hasPermission('users', 'view_detail') && (
        <RowActionButton action="view" label={`Xem chi tiết ${u.fullname}`} onClick={() => handleViewDetails(Number(u.id))} />
      )}
      {canLock &&
        (u.is_active ? (
          <RowActionButton
            action="lock"
            onClick={() => openLockConfirm({ id: Number(u.id), fullname: u.fullname, is_locked: false })}
          />
        ) : (
          <RowActionButton
            action="unlock"
            onClick={() => openLockConfirm({ id: Number(u.id), fullname: u.fullname, is_locked: true })}
          />
        ))}
    </RowActions>
  );

  // The name may wrap to a second line (never word by word), so the table fits the screen at 1366 and 1440 with every column shown
  const renderUserRow = (u: any) => (
    <TableRow key={u.id} className="h-[52px] border-b border-slate-200 transition-colors hover:bg-slate-50">
      <TableCell className={`whitespace-normal ${ADMIN_COL_TEXT}`}>
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-600">
            {u.fullname?.charAt(0).toUpperCase() || <User size={14} />}
          </div>
          <span className="min-w-[8rem] font-semibold text-slate-900">{u.fullname}</span>
        </div>
      </TableCell>
      <TableCell className={ADMIN_COL_TEXT}>
        <div className="flex flex-col gap-0.5">
          <EmailInCell email={u.email} />
          <span className="text-[11px] tabular-nums text-slate-500">{u.phone}</span>
        </div>
      </TableCell>
      <TableCell className={ADMIN_COL_CHIP}>
        <StatusBadge status={u.is_active ? 'active' : 'locked'} />
      </TableCell>
      <TableCell className={`text-sm font-semibold text-slate-700 ${ADMIN_COL_NUM}`}>{u.total_bookings ?? 0}</TableCell>
      <TableCell className={`whitespace-nowrap text-sm font-semibold text-slate-900 ${ADMIN_COL_NUM}`}>{formatVnd(u.total_spent ?? 0)}</TableCell>
      <TableCell className={`whitespace-nowrap ${ADMIN_COL_TEXT}`}>
        <span className="text-xs font-medium text-slate-600">
          {u.last_booking_at ? formatVnDateTime(u.last_booking_at) : 'Chưa đặt'}
        </span>
      </TableCell>
      <TableCell className={`whitespace-nowrap ${ADMIN_COL_TEXT}`}>
        <span className="text-xs font-medium text-slate-600" title={formatVnDateTime(u.created_at)}>
          {formatVnDate(u.created_at)}
        </span>
      </TableCell>
      <TableCell className={`pr-4 ${ADMIN_COL_ACTIONS}`}>{renderRowActions(u)}</TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (isLoading) return <TableSkeleton rows={6} />;
    if (data.length === 0) {
      return hasFilter ? (
        <EmptyState title="Không có khách hàng khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
      ) : (
        <EmptyState title="Chưa có khách hàng nào" />
      );
    }
    // Cells a little tighter than the default (as on the ticket package list), so the 8 columns fit at 1440
    return (
      <Table className="[&_td]:px-3 [&_th]:px-3">
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="border-none hover:bg-transparent">
            <SortableHead label="Khách hàng" column="fullname" {...sortState} />
            <TableHead className={`${ADMIN_TH} py-3 ${ADMIN_COL_TEXT}`}>Email &amp; SĐT</TableHead>
            <TableHead className={`${ADMIN_TH} py-3 ${ADMIN_COL_CHIP}`}>Trạng thái</TableHead>
            <SortableHead label="Lượt đặt" column="total_bookings" align={ADMIN_COL_NUM} {...sortState} />
            <SortableHead label="Tổng chi" column="total_spent" align={ADMIN_COL_NUM} {...sortState} />
            <SortableHead label="Đặt gần nhất" column="last_booking_at" {...sortState} />
            <SortableHead label="Ngày tạo" column="created_at" {...sortState} />
            <TableHead className={`${ADMIN_TH} py-3 pr-4 ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{data.map(renderUserRow)}</TableBody>
      </Table>
    );
  };

  // DETAIL MODAL
  const renderCopyButton = (text: string, what: string) => (
    <button
      type="button"
      onClick={() => copyText(text, what)}
      title={`Sao chép ${what}`}
      aria-label={`Sao chép ${what}`}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
    >
      <Copy size={12} />
    </button>
  );

  // ACCOUNT INFO: a 3-column grid (1 on a phone), each label above its value
  const renderAccountInfo = () => {
    const genderLabel = userDetails.gender
      ? GENDER_LABELS[String(userDetails.gender).toLowerCase()] || userDetails.gender
      : 'Chưa cập nhật';
    const dobLabel = userDetails.dob ? formatVnDate(userDetails.dob) : 'Chưa cập nhật';
    const loginTypeLabel = getLoginTypeLabel(userDetails.login_type);
    return (
      <div className={`${ADMIN_CARD} p-5`}>
        <h3 className="mb-3 text-sm font-bold text-slate-800">Thông tin tài khoản</h3>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-3">
          <InfoCell label="Họ và tên">{userDetails.fullname}</InfoCell>
          <InfoCell label="Email">
            <span className="inline-flex max-w-full items-center gap-1">
              <span className="min-w-0 break-all">{userDetails.email || 'Chưa cập nhật'}</span>
              {userDetails.email && renderCopyButton(userDetails.email, 'email')}
            </span>
          </InfoCell>
          <InfoCell label="Số điện thoại">
            <span className="inline-flex items-center gap-1">
              <span className="tabular-nums">{userDetails.phone || 'Chưa cập nhật'}</span>
              {userDetails.phone && renderCopyButton(userDetails.phone, 'số điện thoại')}
            </span>
          </InfoCell>
          <InfoCell label="Giới tính · Ngày sinh">{`${genderLabel} · ${dobLabel}`}</InfoCell>
          <InfoCell label="Ngày tạo tài khoản">
            {userDetails.account_created_at ? formatVnDateTime(userDetails.account_created_at) : '-'}
          </InfoCell>
          <InfoCell label="Cập nhật lần cuối">{formatVnDateTime(userDetails.user_updated_at)}</InfoCell>
          {/* Almost every customer signs in by email, so the way in is named only when it is another one */}
          {loginTypeLabel !== LOGIN_TYPE_LABELS.email && <InfoCell label="Cách đăng nhập">{loginTypeLabel}</InfoCell>}
        </div>
      </div>
    );
  };

  const renderBookingStats = () => (
    <div className="space-y-3">
      <h3 className="text-sm font-bold text-slate-800">Thống kê đặt vé</h3>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Tổng số đơn" value={userDetails.total_bookings ?? 0} />
        <StatTile label="Đơn đã thanh toán" value={userDetails.paid_bookings ?? 0} />
        <StatTile label="Tổng chi tiêu" value={formatVnd(userDetails.total_spent ?? 0)} />
        <StatTile
          label="Đặt gần nhất"
          value={<span className="text-sm">{userDetails.last_booking_at ? formatVnDateTime(userDetails.last_booking_at) : 'Chưa đặt'}</span>}
        />
      </div>
      <p className="text-xs text-slate-500">Tổng số đơn gồm cả đơn chưa thanh toán và đã hủy. Tổng chi tiêu chỉ tính đơn đã thanh toán.</p>
    </div>
  );

  // RECENT ORDERS: one line per order (code, packages, date, amount, status); on a phone the line wraps into 3 rows.
  // An order that never got a booking code (unpaid, failed) shows its transfer content instead.
  const renderRecentBookingCode = (booking: AdminUserRecentBooking) => {
    // Opens the order in "Đơn hàng", searched by its code
    const code = booking.booking_code || booking.pay_txt_code;
    if (!code) return '-';
    return (
      <Link
        to={`/transactions?q=${encodeURIComponent(code)}`}
        title="Mở đơn này ở Đơn hàng"
        className="rounded hover:bg-blue-50 hover:underline"
      >
        {booking.booking_code ? (
          <CodeText className="text-blue-700">{booking.booking_code}</CodeText>
        ) : (
          <CodeText className="text-slate-500" title="Nội dung chuyển khoản (đơn chưa có mã đặt vé)">
            {booking.pay_txt_code}
          </CodeText>
        )}
      </Link>
    );
  };

  const renderRecentBookingRow = (booking: AdminUserRecentBooking, row_no: number) => {
    const packagesText = recentBookingPackagesText(booking);
    return (
      <li
        key={booking.id ?? row_no}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:grid-cols-[9.5rem_minmax(0,1fr)_7.5rem_6.5rem_7rem]"
      >
        <span className="order-1 min-w-0 truncate text-xs text-slate-800 sm:order-none">{renderRecentBookingCode(booking)}</span>
        <span className="order-3 col-span-2 min-w-0 truncate text-sm text-slate-800 sm:order-none sm:col-span-1" title={packagesText}>
          {packagesText}
        </span>
        <span className="order-4 whitespace-nowrap text-xs text-slate-500 sm:order-none">{formatVnDateTime(booking.created_at)}</span>
        <span className="order-5 whitespace-nowrap text-right text-sm font-semibold tabular-nums text-slate-900 sm:order-none">
          {formatVnd(booking.total_price ?? 0)}
        </span>
        <span className="order-2 text-right sm:order-none">
          <StatusBadge status={booking.payment_status || 'unknown'} />
        </span>
      </li>
    );
  };

  const renderRecentBookings = () => {
    const bookings: AdminUserRecentBooking[] = userDetails.recent_bookings || [];
    return (
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-800">Đơn đặt vé gần đây</h3>
        <div className={`${ADMIN_CARD} overflow-hidden`}>
          {bookings.length === 0 ? (
            <EmptyState title="Chưa có đơn đặt vé" />
          ) : (
            <ul className="divide-y divide-slate-100">{bookings.map(renderRecentBookingRow)}</ul>
          )}
        </div>
        <p className="text-xs text-slate-500">Hiển thị tối đa 10 đơn mới nhất, gồm cả đơn chưa thanh toán và đã hủy.</p>
      </div>
    );
  };

  const renderDetailBody = () => {
    if (isLoadingDetails) return <InlineLoading />;
    if (detailsError) {
      return (
        <div className="rounded-xl border border-red-100 bg-red-50 py-12 text-center text-sm font-semibold text-red-600">{detailsError}</div>
      );
    }
    if (!userDetails) return <EmptyState title="Không tìm thấy khách hàng" />;
    return (
      <div className="space-y-6">
        {renderAccountInfo()}
        {renderBookingStats()}
        {renderRecentBookings()}
      </div>
    );
  };

  const renderDetailLockButton = () => {
    if (!canLock || !userDetails) return undefined;
    const target = { id: Number(userDetails.id), fullname: userDetails.fullname, is_locked: !userDetails.is_active };
    return userDetails.is_active ? (
      <button type="button" className={LOCK_BUTTON_CLASS} onClick={() => openLockConfirm(target)}>
        <Lock className="h-4 w-4" />
        Khóa tài khoản
      </button>
    ) : (
      <button type="button" className={UNLOCK_BUTTON_CLASS} onClick={() => openLockConfirm(target)}>
        <LockOpen className="h-4 w-4" />
        Mở khóa tài khoản
      </button>
    );
  };

  // LOCK / UNLOCK CONFIRMATION
  const renderLockConfirm = () => {
    const isUnlock = Boolean(lockTarget?.is_locked);
    return (
      <ConfirmDialog
        open={Boolean(lockTarget)}
        onOpenChange={(open) => {
          if (!open && !isLockBusy) setLockTarget(null);
        }}
        variant={isUnlock ? 'restore' : 'warning'}
        title={isUnlock ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
        confirmText={isUnlock ? 'Mở khóa' : 'Khóa tài khoản'}
        busy={isLockBusy}
        onConfirm={handleConfirmLock}
        description={
          isUnlock ? (
            <span>
              Mở khóa tài khoản của <strong>{lockTarget?.fullname}</strong>? Khách hàng sẽ đăng nhập và đặt vé được trở lại.
            </span>
          ) : (
            <span className="block space-y-3">
              <span className="block">
                Khóa tài khoản của <strong>{lockTarget?.fullname}</strong>? Khách hàng sẽ bị đăng xuất khỏi mọi thiết bị và không đăng nhập được
                cho đến khi được mở khóa.
              </span>
              <span className="block">
                <label htmlFor="fmi_lock_reason" className="mb-1 block text-xs font-medium text-slate-700">
                  Lý do khóa (không bắt buộc)
                </label>
                <Textarea
                  id="fmi_lock_reason"
                  value={lockReason}
                  maxLength={LOCK_REASON_MAX_LENGTH}
                  onChange={(e) => setLockReason(e.target.value)}
                  placeholder="Ví dụ: Nghi ngờ gian lận thanh toán"
                  rows={3}
                  className="rounded-xl border-slate-300 text-sm"
                />
              </span>
            </span>
          )
        }
      />
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Tài khoản khách hàng"
        description={loading_count_text(isLoading, usersLength, userCountText)}
        actions={<RefreshButton onClick={onRefresh} loading={isLoading} />}
      />

      {renderToolbar()}

      <div className={`${ADMIN_CARD} overflow-hidden`}>{renderTable()}</div>

      <AdminPagination
        page={list.page}
        totalPages={totalPages}
        onPageChange={list.setPage}
        totalLabel={loading_count_text(isLoading, usersLength, `${usersLength} khách hàng`)}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
      />

      <AdminDialog
        open={isDetailsOpen}
        onClose={handleCloseDetails}
        mode="view"
        size="lg"
        icon={<User className="h-5 w-5" />}
        title={userDetails?.fullname || 'Chi tiết khách hàng'}
        subtitle="Thông tin tài khoản khách hàng"
        titleExtra={userDetails ? <StatusBadge status={userDetails.is_active ? 'active' : 'locked'} /> : undefined}
        footer={<AdminDialogFooter onCancel={handleCloseDetails} cancelText={ADMIN_TEXT.close} leading={renderDetailLockButton()} />}
      >
        {renderDetailBody()}
      </AdminDialog>

      {renderLockConfirm()}
    </div>
  );
}
