import { useState } from 'react';
import { roleDisplayName } from './roleConstants';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { isValidStaffPhone, STAFF_PHONE_INVALID_MESSAGE } from '@shared/staff-profile';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { request } from '@/lib/api/http';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { CodeText } from '@/components/admin/common/CodeText';
import { FormField, FormSection } from '@/components/admin/common/FormField';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_INPUT,
  ADMIN_TEXT,
  ADMIN_COL_TEXT,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS
} from '@/components/admin/common/adminTokens';
import { getAdminBranchOptions } from '@/lib/api';
import { getStaffTrackingApi } from '@/lib/api/admin-ops';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { useStaffStore } from '@/store/staffStore';
import { useNavigate } from 'react-router-dom';
import { useStaffPermission, useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { formatVnDate, formatVnDateTime } from '@/lib/format';
import {
  Info,
  Search,
  RefreshCw,
  Plus,
  Trash2,
  Key,
  User,
  Mail,
  Phone,
  Shield,
  Building2,
  History,
  UserPlus,
  UserCog
} from 'lucide-react';

// Branches listed in the table row; the rest collapse into a +N chip with a tooltip
const MAX_BRANCHES_SHOWN = 2;

// Under the locked email of the edit form: nobody changes a staff email, the Super Admin included (the server's words)
const STAFF_EMAIL_LOCKED_HINT = 'Email đăng nhập không đổi được. Cần email khác thì tạo tài khoản nhân viên mới.';

interface Staff {
  id: number;
  email: string;
  fullname: string;
  phone?: string;
  isSuperAdmin: boolean;
  forcePasswordChange: boolean;
  isActive?: boolean;
  roleIds?: number[];
  roles?: string[];
  branchIds?: number[];
  branchNames?: string[];
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface Role {
  id: number;
  name: string;
  description?: string;
  level: number;
}

interface Branch {
  id: number;
  name: string;
  address?: string;
  is_default?: boolean;
}

interface StaffListResponse {
  items: Staff[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export default function StaffPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const permissions = useStaffPermissions();
  const isSuperAdmin = useIsSuperAdmin();

  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [localSearch, setLocalSearch] = useState('');

  const handleSearchStaff = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSearch(localSearch);
    setPage(1);
  };
  const [filterRole, setFilterRole] = useState('');
  const [filterBranch, setFilterBranch] = useState(isSuperAdmin ? 'all' : '');
  // '' and 'all' both mean "every role / every branch"
  const isFiltered = !!search || (!!filterRole && filterRole !== 'all') || (!!filterBranch && filterBranch !== 'all');
  // "Bỏ lọc": search, role and branch back to "show everything"
  const clear_filters = () => {
    setLocalSearch('');
    setSearch('');
    setFilterRole('');
    setFilterBranch(isSuperAdmin ? 'all' : '');
    setPage(1);
  };
  const [selectedStaff, setSelectedStaff] = useState<Staff | null>(null);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isResetPasswordDialogOpen, setIsResetPasswordDialogOpen] = useState(false);
  const [isDetailDialogOpen, setIsDetailDialogOpen] = useState(false);
  // A password generated by the server. Shown once after creating a staff member or resetting a password.
  const [credentialNotice, setCredentialNotice] = useState<{
    title: string;
    staffName: string;
    email?: string;
    password: string;
  } | null>(null);
  const currentStaffId = staff?.id;

  // Permission helpers
  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };

  // Form state
  const [formData, setFormData] = useState({
    email: '',
    fullname: '',
    phone: '',
    roleIds: [] as number[],
    branchIds: [] as number[],
    isActive: true
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Alert dialogs moved below mutations


  // Fetch staff list
  const { data: staffData, isFetching: staffLoading } = useQuery({
    queryKey: ['staff', page, pageSize, search, filterRole, filterBranch],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize)
      });
      // Deactivated staff are listed too (with a badge), otherwise they could never be seen or reactivated
      params.append('includeInactive', 'true');
      if (search) params.append('q', search);
      if (filterRole && filterRole !== 'all') params.append('roleId', filterRole);
      if (filterBranch && filterBranch !== 'all') params.append('branchId', filterBranch);
      return request(`/api/admin/staff?${params}`) as Promise<StaffListResponse>;
    }
  });

  // Who created / last changed the staff member: the list does not carry it, so it is read when the detail opens
  const { data: staffTracking, isFetching: staffTrackingLoading } = useQuery({
    queryKey: ['staff-tracking', selectedStaff?.id],
    queryFn: async () => (await getStaffTrackingApi(selectedStaff!.id)).staff,
    enabled: isDetailDialogOpen && !!selectedStaff
  });
  const trackingName = (name: string | null | undefined) => (staffTrackingLoading ? '...' : name || 'Hệ thống');

  // Permission helpers
  const canViewBranches = useStaffPermission('branches', 'view');
  const canViewRoles = useStaffPermission('roles', 'view');

  // Fetch roles
  const { data: rolesData } = useQuery({
    queryKey: ['roles'],
    queryFn: async () => {
      return request('/api/admin/roles?pageSize=100');
    },
    enabled: canViewRoles
  });

  // Fetch branches
  const { data: branchesData } = useQuery({
    queryKey: ['branches'],
    queryFn: async () => {
      return getAdminBranchOptions({ includeInactive: true });
    },
    enabled: canViewBranches
  });

  // Create staff mutation
  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      return request('/api/admin/staff', {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },
    onSuccess: (data: any, variables: any) => {
      notify.created('nhân viên');
      if (data?.generated_password) {
        setCredentialNotice({
          title: 'Tài khoản nhân viên đã được tạo',
          staffName: variables?.fullname || '',
          // as stored: trimmed, lower case (the server normalizes the typed email)
          email: String(data?.staff?.email || variables?.email || '').trim().toLowerCase(),
          password: data.generated_password
        });
      } else {
        // Only the Super Admin sees the password on screen; everyone else is told it went to the staff member's email
        notify.success('Thông tin đăng nhập đã được gửi vào email nhân viên');
      }
      setIsCreateDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['staff'] });
      queryClient.invalidateQueries({ queryKey: ['staff', page, pageSize, search, filterRole, filterBranch] });
    },
    onError: (err: any) => {
      notify.error(err, 'Không tạo được nhân viên');
    }
  });

  // Update staff mutation
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {

      return request(`/api/admin/staff/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    },
    onSuccess: () => {
      notify.saved('nhân viên');
      setIsEditDialogOpen(false);
      setSelectedStaff(null);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['staff'] });
    },
    onError: (err: any) => {
      notify.error(err, 'Không lưu được nhân viên');
    }
  });

  // Delete staff mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      return request(`/api/admin/staff/${id}`, {
        method: 'DELETE'
      });
    },
    onSuccess: () => {
      notify.deleted('nhân viên');
      setIsDeleteDialogOpen(false);
      setSelectedStaff(null);
      queryClient.invalidateQueries({ queryKey: ['staff'] });
    },
    onError: (err: any) => {
      notify.error(err, 'Không xóa được nhân viên');
    }
  });

  // Reset password mutation
  const resetPasswordMutation = useMutation({
    mutationFn: async (target: { id: number; fullname: string; email: string }) => {
      return request(`/api/admin/staff/${target.id}/reset-password`, {
        method: 'POST'
      });
    },
    onSuccess: (data: any, target: { id: number; fullname: string; email: string }) => {
      notify.success('Đã đặt lại mật khẩu');
      if (data?.generated_password) {
        setCredentialNotice({
          title: 'Mật khẩu mới của nhân viên',
          staffName: target.fullname,
          email: target.email,
          password: data.generated_password
        });
      }
      setIsResetPasswordDialogOpen(false);
      setSelectedStaff(null);
    },
    onError: (err: any) => {
      notify.error(err, 'Không đặt lại được mật khẩu');
    }
  });

  const isCreateDirty =
    formData.email !== '' ||
    formData.fullname !== '' ||
    formData.phone !== '' ||
    formData.roleIds.length > 0 ||
    JSON.stringify(formData.branchIds) !== JSON.stringify(startingBranchIds());

  const isEditDirty = selectedStaff
    ? formData.fullname !== selectedStaff.fullname ||
      formData.phone !== (selectedStaff.phone || '') ||
      formData.isActive !== (selectedStaff.isActive !== false) ||
      JSON.stringify(formData.roleIds.slice().sort()) !== JSON.stringify((selectedStaff.roleIds || []).slice().sort()) ||
      JSON.stringify(formData.branchIds.slice().sort()) !== JSON.stringify((selectedStaff.branchIds || []).slice().sort())
    : false;

  // Called once the dialog is really allowed to close (AdminDialog asks about unsaved changes itself)
  const closeCreateDialog = () => {
    setIsCreateDialogOpen(false);
    resetForm();
  };

  const closeEditDialog = () => {
    setIsEditDialogOpen(false);
    resetForm();
  };

  // A new staff member starts with the default branch ticked; when the creator does not manage it, their first branch
  function startingBranchIds(): number[] {
    const branchOptions: Branch[] = (branchesData as any)?.items || [];
    const defaultBranch = branchOptions.find((branch) => branch.is_default) || branchOptions[0];
    return defaultBranch ? [defaultBranch.id] : [];
  }

  const resetForm = () => {
    setFormData({
      email: '',
      fullname: '',
      phone: '',
      roleIds: [],
      branchIds: startingBranchIds(),
      isActive: true
    });
    setErrors({});
  };


  // Checks shared by create and edit. A role is required, but only when this user is allowed to set roles.
  const validateStaffForm = (editedStaffIsSuperAdmin: boolean): Record<string, string> => {
    const newErrors: Record<string, string> = {};
    if (!formData.fullname?.trim()) {
      newErrors.fullname = 'Vui lòng nhập họ và tên';
    }
    if (formData.phone.trim() && !isValidStaffPhone(formData.phone.trim())) {
      newErrors.phone = STAFF_PHONE_INVALID_MESSAGE;
    }
    if (isSuperAdmin && !editedStaffIsSuperAdmin && formData.roleIds.length === 0) {
      newErrors.roleIds = 'Vui lòng chọn ít nhất một vai trò';
    }
    if (!editedStaffIsSuperAdmin && formData.branchIds.length === 0) {
      newErrors.branchIds = 'Vui lòng chọn ít nhất một chi nhánh';
    }
    return newErrors;
  };

  const handleCreate = () => {
    const newErrors = validateStaffForm(false);
    if (!formData.email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      newErrors.email = 'Email không hợp lệ';
    }
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }
    const dataToSend: any = {
      ...formData
    };
    delete dataToSend.isActive; // a new account is always active
    if (!isSuperAdmin) {
      delete dataToSend.roleIds; // only a super admin can set roles
    }
    createMutation.mutate(dataToSend);
  };

  const handleUpdate = () => {
    if (!selectedStaff) return;
    const newErrors = validateStaffForm(selectedStaff.isSuperAdmin);
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }
    // A Super Admin account can only have its name and phone changed here (the server refuses anything else)
    const dataToSend: any = selectedStaff.isSuperAdmin
      ? { fullname: formData.fullname, phone: formData.phone }
      : { ...formData };
    if (!isSuperAdmin) {
      delete dataToSend.roleIds; // only a super admin can set roles
    }
    updateMutation.mutate({
      id: selectedStaff.id,
      data: dataToSend
    });
  };

  const copyGeneratedPassword = async () => {
    if (!credentialNotice) return;
    try {
      await navigator.clipboard.writeText(credentialNotice.password);
      notify.copied('mật khẩu');
    } catch {
      notify.error('Không sao chép được, hãy bôi đen và sao chép thủ công');
    }
  };

  const handleDelete = () => {
    if (!selectedStaff) return;
    deleteMutation.mutate(selectedStaff.id);
  };

  const handleResetPassword = () => {
    if (!selectedStaff) return;
    resetPasswordMutation.mutate({
      id: selectedStaff.id,
      fullname: selectedStaff.fullname,
      email: selectedStaff.email
    });
  };

  const openDetailDialog = (target: Staff) => {
    setSelectedStaff(target);
    setIsDetailDialogOpen(true);
  };

  const openEditDialog = (staff: Staff) => {
    setSelectedStaff(staff);
    setFormData({
      email: staff.email,
      fullname: staff.fullname,
      phone: staff.phone || '',
      roleIds: staff.roleIds || [],
      branchIds: staff.branchIds || [],
      isActive: staff.isActive !== false
    });
    setIsEditDialogOpen(true);
  };

  const toggleBranch = (branchId: number) => {
    if (errors.branchIds) setErrors((prev) => ({ ...prev, branchIds: '' }));
    setFormData((prev) => ({
      ...prev,
      branchIds: prev.branchIds.includes(branchId)
        ? prev.branchIds.filter((id) => id !== branchId)
        : [...prev.branchIds, branchId]
    }));
  };

  const toggleRole = (roleId: number) => {
    setFormData((prev) => ({
      ...prev,
      roleIds: prev.roleIds.includes(roleId) ? prev.roleIds.filter((id) => id !== roleId) : [...prev.roleIds, roleId]
    }));
    if (errors.roleIds) setErrors((prev) => ({ ...prev, roleIds: '' }));
  };

  const toggleAllBranches = (shouldSelectAll: boolean) => {
    setFormData((prev) => ({ ...prev, branchIds: shouldSelectAll ? branches.map((branch: Branch) => branch.id) : [] }));
  };

  const roles = (rolesData as any)?.items || [];
  const branches = (branchesData as any)?.items || [];
  const staffList = (staffData as any)?.items || [];
  const total = (staffData as any)?.total || 0;
  const totalPages = Math.ceil(total / pageSize);

  const handleLogout = () => {
    clearStaff();
    navigate('/login');
  };

  // ROLE FIELD: several roles can be given to one staff member (the server accepts a list)
  const renderRoleField = (idPrefix: string) => (
    <div>
      <Label>Vai trò {isSuperAdmin ? '*' : ''}</Label>
      <div
        className={`grid grid-cols-2 gap-2 mt-2 max-h-40 overflow-y-auto border rounded p-2 ${errors.roleIds ? 'border-destructive' : ''}`}
      >
        {roles.map((role: Role) => (
          <div key={role.id} className="flex items-center space-x-2">
            <Checkbox
              id={`${idPrefix}-role-${role.id}`}
              checked={formData.roleIds.includes(role.id)}
              onCheckedChange={() => toggleRole(role.id)}
              disabled={!isSuperAdmin}
            />
            <Label htmlFor={`${idPrefix}-role-${role.id}`} className="text-sm">
              {roleDisplayName(role.name)}
            </Label>
          </div>
        ))}
      </div>
      {errors.roleIds && <p className="text-destructive text-xs mt-1">{errors.roleIds}</p>}
      {!isSuperAdmin && <p className="text-xs text-slate-500 mt-1">Chỉ siêu quản trị mới được đổi vai trò.</p>}
    </div>
  );

  // SELECT ALL BRANCHES: one checkbox above the branch list
  const renderSelectAllBranches = (idPrefix: string) => (
    <div className="flex items-center space-x-2">
      <Checkbox
        id={`${idPrefix}-branch-all`}
        checked={branches.length > 0 && formData.branchIds.length === branches.length}
        onCheckedChange={(checked) => toggleAllBranches(checked === true)}
      />
      <Label htmlFor={`${idPrefix}-branch-all`} className="text-xs font-normal text-slate-600">
        Chọn tất cả chi nhánh
      </Label>
    </div>
  );



  return (
    <AdminLayout
      active={'staff' as any}
      setActive={() => {}}
      adminEmailState={staff?.email || 'admin@email.com'}
      handleLogout={handleLogout}
    >
      <div className="space-y-6">
        <PageHeader title="Tài khoản nhân viên" description={`Tổng cộng ${staffData?.total || 0} nhân viên trong hệ thống`} />

        {/* TOOLBAR */}
        <div className={`${ADMIN_CARD} flex flex-col items-start justify-between gap-4 p-4 xl:flex-row xl:items-center`}>
          <form onSubmit={handleSearchStaff} className="flex w-full gap-2 xl:w-auto">
            <div className="relative w-[320px] max-w-full">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="text"
                placeholder="Tìm theo email hoặc tên..."
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                className={`${ADMIN_INPUT} pl-10`}
              />
            </div>
            <Button type="submit" className={`${ADMIN_BTN_PRIMARY} shrink-0 gap-1.5`}>
              <Search className="h-4 w-4" /> Tìm kiếm
            </Button>
          </form>

          <div className="flex w-full flex-wrap items-center justify-start gap-2.5 xl:w-auto xl:justify-end">
            <select
              value={filterRole}
              onChange={(e) => {
                setFilterRole(e.target.value);
                setPage(1);
              }}
              className="h-10 min-w-[140px] cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="all">Tất cả vai trò</option>
              {roles.map((role: Role) => (
                <option key={role.id} value={String(role.id)}>
                  {roleDisplayName(role.name)}
                </option>
              ))}
            </select>

            <select
              value={filterBranch}
              onChange={(e) => {
                setFilterBranch(e.target.value);
                setPage(1);
              }}
              className="h-10 min-w-[140px] cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-sm shadow-sm outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="all">Tất cả chi nhánh</option>
              {branches.map((branch: Branch) => (
                <option key={branch.id} value={String(branch.id)}>
                  {branch.name}
                </option>
              ))}
            </select>

            {hasPermission('staff', 'view_deleted') && (
              <Button variant="outline" onClick={() => navigate('/deleted/staff')} className={`${ADMIN_BTN_OUTLINE} gap-2`}>
                <Trash2 className="h-4 w-4" />
                <span className="hidden sm:inline">Xem đã xóa</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={() => queryClient.invalidateQueries({ queryKey: ['staff'] })}
              className={`${ADMIN_BTN_OUTLINE} gap-2`}
            >
              <RefreshCw className="h-4 w-4" /> Làm mới
            </Button>

            {hasPermission('staff', 'create') && (
              <Button
                onClick={() => {
                  resetForm();
                  setIsCreateDialogOpen(true);
                }}
                className={`${ADMIN_BTN_PRIMARY} gap-2`}
              >
                <Plus className="h-4 w-4" /> Thêm nhân viên
              </Button>
            )}
          </div>
        </div>

        <div className={`${ADMIN_CARD} overflow-hidden`}>
          {staffLoading ? (
            <TableSkeleton />
          ) : (
            <Table>
              <TableHeader className={ADMIN_TABLE_HEAD}>
                <TableRow className="hover:bg-transparent">
                  <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Nhân viên</TableHead>
                  <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>SĐT</TableHead>
                  <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Vai trò</TableHead>
                  <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Chi nhánh phụ trách</TableHead>
                  <TableHead className={`${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Trạng thái</TableHead>
                  <TableHead className={`hidden xl:table-cell ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Đăng nhập cuối</TableHead>
                  <TableHead className={`hidden 2xl:table-cell ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Ngày tạo</TableHead>
                  <TableHead className={`${ADMIN_TH} ${ADMIN_COL_ACTIONS}`}>Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staffList.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={8} className="p-0">
                      {isFiltered ? (
                        <EmptyState title="Không có nhân viên khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
                      ) : (
                        <EmptyState title="Chưa có nhân viên nào" />
                      )}
                    </TableCell>
                  </TableRow>
                )}
                {staffList.map((staff: Staff) => (
                  <TableRow key={staff.id}>
                    {/* Limits sit on the text, not on the cell: a table cell grows to fit text that does not wrap */}
                    <TableCell className={ADMIN_COL_TEXT}>
                      <div className="max-w-[180px] truncate text-[13px] font-medium text-slate-900" title={staff.fullname}>
                        {staff.fullname}
                      </div>
                      <div className="max-w-[180px] truncate text-xs text-slate-500" title={staff.email}>
                        {staff.email}
                      </div>
                    </TableCell>
                    <TableCell className={ADMIN_COL_TEXT}>{staff.phone || '-'}</TableCell>
                    <TableCell className={ADMIN_COL_TEXT}>
                      {staff.isSuperAdmin ? (
                        <span className="whitespace-nowrap font-semibold text-purple-700">Siêu quản trị</span>
                      ) : (
                        <span
                          className="block max-w-[150px] truncate"
                          title={staff.roles?.map(roleDisplayName).join(', ') || ''}
                        >
                          {staff.roles?.map(roleDisplayName).join(', ') || '-'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={ADMIN_COL_TEXT}>
                      {staff.isSuperAdmin ? (
                        <span className="whitespace-nowrap italic text-slate-500">Tất cả chi nhánh</span>
                      ) : !staff.branchNames?.length ? (
                        '-'
                      ) : (
                        // One branch per line, a long name wraps instead of being cut; the column takes the room left
                        <span className="flex items-start gap-1.5">
                          <span className="min-w-[8rem] max-w-[240px] whitespace-normal leading-snug" title={staff.branchNames.join(', ')}>
                            {staff.branchNames.slice(0, MAX_BRANCHES_SHOWN).map((branch_name: string) => (
                              <span key={branch_name} className="block">
                                {branch_name}
                              </span>
                            ))}
                          </span>
                          {staff.branchNames.length > MAX_BRANCHES_SHOWN && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="shrink-0 cursor-default rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                                  +{staff.branchNames.length - MAX_BRANCHES_SHOWN}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>
                                {staff.branchNames.map((branch_name: string) => (
                                  <div key={branch_name}>{branch_name}</div>
                                ))}
                              </TooltipContent>
                            </Tooltip>
                          )}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={ADMIN_COL_CHIP}>
                      <StatusBadge status={staff.isActive === false ? 'inactive' : 'active'} />
                      {/* The account is not set up yet: the staff member has not replaced the password they were given */}
                      {staff.forcePasswordChange && (
                        <span
                          className="mt-0.5 block text-[11px] font-medium text-amber-700"
                          title="Nhân viên phải đổi mật khẩu ở lần đăng nhập đầu"
                        >
                          Chưa đổi mật khẩu
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={`hidden xl:table-cell ${ADMIN_COL_TEXT}`}>
                      {staff.lastLoginAt ? formatVnDateTime(staff.lastLoginAt) : 'Chưa đăng nhập'}
                    </TableCell>
                    <TableCell className={`hidden 2xl:table-cell ${ADMIN_COL_TEXT}`}>{formatVnDate(staff.createdAt)}</TableCell>
                    <TableCell className={ADMIN_COL_ACTIONS}>
                      <RowActions>
                        <RowActionButton action="view" onClick={() => openDetailDialog(staff)} />
                        {hasPermission('staff', 'edit') && <RowActionButton action="edit" onClick={() => openEditDialog(staff)} />}
                        {isSuperAdmin && hasPermission('staff', 'reset_password') && staff.id !== currentStaffId && (
                          <RowActionButton
                            action="resetPassword"
                            onClick={() => {
                              setSelectedStaff(staff);
                              setIsResetPasswordDialogOpen(true);
                            }}
                          />
                        )}
                        {!staff.isSuperAdmin && hasPermission('staff', 'delete') && (
                          <RowActionButton
                            action="delete"
                            onClick={() => {
                              setSelectedStaff(staff);
                              setIsDeleteDialogOpen(true);
                            }}
                          />
                        )}
                      </RowActions>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        <AdminPagination page={page} totalPages={totalPages || 1} onPageChange={setPage} totalLabel={`${total} nhân viên`} />

        {/* CREATE DIALOG */}
        <AdminDialog
          open={isCreateDialogOpen}
          onClose={closeCreateDialog}
          icon={<UserPlus className="h-5 w-5" />}
          title="Thêm nhân viên"
          subtitle="Tài khoản đăng nhập trang quản trị"
          size="md"
          mode="form"
          dirty={isCreateDirty}
          busy={createMutation.isPending}
          footer={
            <AdminDialogFooter
              onCancel={() => closeCreateDialog()}
              onSubmit={handleCreate}
              submitText={ADMIN_TEXT.create}
              busy={createMutation.isPending}
            />
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCreate();
            }}
            className="space-y-4"
          >
            <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
            <FormField label="Email" required error={errors.email}>
              <Input
                value={formData.email}
                onChange={(e) => {
                  setFormData({ ...formData, email: e.target.value });
                  if (errors.email) setErrors((prev) => ({ ...prev, email: '' }));
                }}
                className={errors.email ? `${ADMIN_INPUT} border-destructive` : ADMIN_INPUT}
              />
            </FormField>
            <FormField label="Họ và tên" required error={errors.fullname}>
              <Input
                value={formData.fullname}
                onChange={(e) => {
                  setFormData({ ...formData, fullname: e.target.value });
                  if (errors.fullname) setErrors((prev) => ({ ...prev, fullname: '' }));
                }}
                className={errors.fullname ? `${ADMIN_INPUT} border-destructive` : ADMIN_INPUT}
              />
            </FormField>
            <FormField label="Số điện thoại" error={errors.phone}>
              <Input
                value={formData.phone}
                onChange={(e) => {
                  setFormData({ ...formData, phone: e.target.value });
                  if (errors.phone) setErrors((prev) => ({ ...prev, phone: '' }));
                }}
                className={errors.phone ? `${ADMIN_INPUT} border-destructive` : ADMIN_INPUT}
              />
            </FormField>
            {renderRoleField('create')}
            <div>
              <div className="flex items-center justify-between">
                <Label>Chi nhánh phụ trách</Label>
                {renderSelectAllBranches('create')}
              </div>
              <div className="mt-2 grid max-h-40 grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2">
                {branches.map((branch: Branch) => (
                  <div key={branch.id} className="flex items-center space-x-2">
                    <Checkbox
                      id={`branch-${branch.id}`}
                      checked={formData.branchIds.includes(branch.id)}
                      onCheckedChange={() => toggleBranch(branch.id)}
                    />
                    <Label htmlFor={`branch-${branch.id}`} className="text-sm">
                      {branch.name}
                    </Label>
                  </div>
                ))}
              </div>
              {errors.branchIds && <p className="text-destructive text-xs mt-1">{errors.branchIds}</p>}
            </div>
            <div className="flex items-start gap-2 px-1 text-xs text-gray-500">
              <Info className="mt-0.5 h-3.5 w-3.5 text-blue-400/70" />
              <span>Mật khẩu được tạo tự động và gửi vào email của nhân viên. Mật khẩu cũng hiện một lần sau khi tạo, phòng khi thư chưa tới.</span>
            </div>
          </form>
        </AdminDialog>

        {/* EDIT DIALOG */}
        <AdminDialog
          open={isEditDialogOpen}
          onClose={closeEditDialog}
          icon={<UserCog className="h-5 w-5" />}
          title="Chỉnh sửa nhân viên"
          subtitle="Thông tin, vai trò và chi nhánh phụ trách"
          size="md"
          mode="form"
          dirty={isEditDirty}
          busy={updateMutation.isPending}
          footer={
            <AdminDialogFooter
              onCancel={() => closeEditDialog()}
              onSubmit={handleUpdate}
              submitText={ADMIN_TEXT.save}
              busy={updateMutation.isPending}
            />
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleUpdate();
            }}
            className="space-y-4"
          >
            <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
            <FormField label="Email" htmlFor="fmi_staff_edit_email" helper={STAFF_EMAIL_LOCKED_HINT}>
              <Input
                id="fmi_staff_edit_email"
                value={formData.email}
                disabled
                readOnly
                className={`${ADMIN_INPUT} cursor-not-allowed border-slate-200 bg-slate-100 text-slate-500`}
              />
            </FormField>
            <FormField label="Họ và tên" required error={errors.fullname}>
              <Input
                value={formData.fullname}
                onChange={(e) => {
                  setFormData({ ...formData, fullname: e.target.value });
                  if (errors.fullname) setErrors((prev) => ({ ...prev, fullname: '' }));
                }}
                className={errors.fullname ? `${ADMIN_INPUT} border-destructive` : ADMIN_INPUT}
              />
            </FormField>
            <FormField label="Số điện thoại" error={errors.phone}>
              <Input
                value={formData.phone}
                onChange={(e) => {
                  setFormData({ ...formData, phone: e.target.value });
                  if (errors.phone) setErrors((prev) => ({ ...prev, phone: '' }));
                }}
                className={errors.phone ? `${ADMIN_INPUT} border-destructive` : ADMIN_INPUT}
              />
            </FormField>
            {selectedStaff?.isSuperAdmin ? (
              <div>
                <Label>Vai trò</Label>
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-purple-100 bg-purple-50 p-2 text-sm font-bold text-purple-700">
                  <Shield className="h-4 w-4" />
                  SIÊU QUẢN TRỊ (Tất cả quyền)
                </div>
              </div>
            ) : (
              renderRoleField('edit')
            )}
            <div>
              <div className="flex items-center justify-between">
                <Label>Chi nhánh phụ trách</Label>
                {!selectedStaff?.isSuperAdmin && renderSelectAllBranches('edit')}
              </div>
              {selectedStaff?.isSuperAdmin ? (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 p-2 text-sm font-bold text-blue-700">
                  <Building2 className="h-4 w-4" />
                  TẤT CẢ CHI NHÁNH
                </div>
              ) : (
                <div className="mt-2 grid max-h-40 grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2">
                  {branches.map((branch: Branch) => (
                    <div key={branch.id} className="flex items-center space-x-2">
                      <Checkbox
                        id={`edit-branch-${branch.id}`}
                        checked={formData.branchIds.includes(branch.id)}
                        onCheckedChange={() => toggleBranch(branch.id)}
                      />
                      <Label htmlFor={`edit-branch-${branch.id}`} className="text-sm">
                        {branch.name}
                      </Label>
                    </div>
                  ))}
                </div>
              )}
              {errors.branchIds && <p className="text-destructive text-xs mt-1">{errors.branchIds}</p>}
            </div>
            {!selectedStaff?.isSuperAdmin && (
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
                <div>
                  <Label htmlFor="fmi_staff_is_active" className="text-sm font-semibold text-slate-700">
                    Tài khoản hoạt động
                  </Label>
                  <p className="mt-0.5 text-xs text-slate-500">Tắt để khóa đăng nhập mà không xóa nhân viên.</p>
                </div>
                <Switch
                  id="fmi_staff_is_active"
                  checked={formData.isActive}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, isActive: checked }))}
                />
              </div>
            )}
            <div className="flex items-start gap-2 px-1 text-xs text-gray-500">
              <Info className="mt-0.5 h-3.5 w-3.5 text-blue-400/70" />
              <span>
                {selectedStaff?.forcePasswordChange
                  ? 'Nhân viên chưa đổi mật khẩu lần đầu.'
                  : 'Nhân viên đã đổi mật khẩu lần đầu.'}
              </span>
            </div>
          </form>
        </AdminDialog>

        {/* DELETE DIALOG */}
        <ConfirmDialog
          open={isDeleteDialogOpen}
          onOpenChange={setIsDeleteDialogOpen}
          variant="danger"
          title="Xóa nhân viên"
          description={<>Bạn có chắc chắn muốn xóa nhân viên "{selectedStaff?.fullname}"? Bạn có thể khôi phục lại từ mục "Xem đã xóa".</>}
          onConfirm={handleDelete}
          busy={deleteMutation.isPending}
        />

        {/* RESET PASSWORD DIALOG */}
        <ConfirmDialog
          open={isResetPasswordDialogOpen}
          onOpenChange={setIsResetPasswordDialogOpen}
          variant="warning"
          title="Đặt lại mật khẩu"
          confirmText="Đặt lại mật khẩu"
          description={
            <>
              Bạn có chắc chắn muốn đặt lại mật khẩu cho nhân viên "{selectedStaff?.fullname}"? Mật khẩu mới chỉ hiển thị một
              lần ngay sau khi xác nhận, và nhân viên sẽ bị đăng xuất khỏi mọi thiết bị.
            </>
          }
          onConfirm={handleResetPassword}
          busy={resetPasswordMutation.isPending}
        />

        {/* GENERATED PASSWORD: SHOWN ONCE */}
        <AdminDialog
          open={!!credentialNotice}
          onClose={() => setCredentialNotice(null)}
          title={credentialNotice?.title ?? ''}
          size="sm"
          mode="form"
          footer={<Button className={ADMIN_BTN_PRIMARY} onClick={() => setCredentialNotice(null)}>Đã ghi lại, đóng</Button>}
        >
          <div className="space-y-3 text-sm text-slate-600">
            <p>
              Nhân viên: <b>{credentialNotice?.staffName}</b>
              {credentialNotice?.email ? <> ({credentialNotice.email})</> : null}
            </p>
            <div className="flex items-center gap-2">
              <span className="flex-1 select-all rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-900">
                <CodeText>{credentialNotice?.password}</CodeText>
              </span>
              <Button type="button" variant="outline" className={ADMIN_BTN_OUTLINE} onClick={copyGeneratedPassword}>
                Sao chép
              </Button>
            </div>
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Mật khẩu đã được gửi vào email của nhân viên. Mật khẩu chỉ hiện một lần ở đây, phòng khi thư chưa tới;
              đóng cửa sổ này là không xem lại được nữa. Nhân viên sẽ phải đổi mật khẩu ở lần đăng nhập đầu tiên.
            </p>
          </div>
        </AdminDialog>

        {/* DETAIL DIALOG */}
        <AdminDialog
          open={isDetailDialogOpen}
          onClose={() => setIsDetailDialogOpen(false)}
          icon={<User className="h-5 w-5" />}
          title="Chi tiết nhân viên"
          subtitle="Tài khoản, phân quyền và lịch sử"
          size="lg"
          mode="view"
          footer={
            <AdminDialogFooter
              onCancel={() => setIsDetailDialogOpen(false)}
              cancelText={ADMIN_TEXT.close}
              onSubmit={
                selectedStaff && hasPermission('staff', 'edit')
                  ? () => {
                      setIsDetailDialogOpen(false);
                      openEditDialog(selectedStaff);
                    }
                  : undefined
              }
              submitText={ADMIN_TEXT.edit}
            />
          }
        >
          {selectedStaff && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Account Info */}
              <FormSection title="Thông tin tài khoản" icon={<User className="h-4 w-4 text-blue-500" />} className="h-fit">
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <Mail className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <div className="space-y-0.5">
                      <Label className="text-[11px] font-medium uppercase text-slate-500">Email</Label>
                      <div className="break-all text-sm font-semibold text-slate-900">{selectedStaff.email}</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Info className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <div className="space-y-0.5">
                      <Label className="text-[11px] font-medium uppercase text-slate-500">Họ và tên</Label>
                      <div className="text-sm font-medium text-slate-700">{selectedStaff.fullname}</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Phone className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <div className="space-y-0.5">
                      <Label className="text-[11px] font-medium uppercase text-slate-500">Số điện thoại</Label>
                      <div className="text-sm text-slate-700">{selectedStaff.phone || 'Chưa cập nhật'}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {selectedStaff.isSuperAdmin && <StatusBadge tone="info">Siêu quản trị</StatusBadge>}
                    {selectedStaff.forcePasswordChange && <StatusBadge tone="warning">Chưa đổi mật khẩu</StatusBadge>}
                    {selectedStaff.isActive === false ? (
                      <StatusBadge status="inactive" />
                    ) : (
                      !selectedStaff.isSuperAdmin && !selectedStaff.forcePasswordChange && <StatusBadge status="active" />
                    )}
                  </div>
                </div>
              </FormSection>

              {/* Assignments */}
              <FormSection title="Phân quyền & chi nhánh" icon={<Shield className="h-4 w-4 text-blue-500" />} className="h-fit">
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Key className="h-3.5 w-3.5 text-slate-400" />
                      <Label className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Vai trò</Label>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedStaff.isSuperAdmin ? (
                        <Badge variant="outline" className="border-purple-200 bg-purple-50 px-2 py-0 text-[11px] font-bold text-purple-700">
                          SIÊU QUẢN TRỊ
                        </Badge>
                      ) : selectedStaff.roles && selectedStaff.roles.length > 0 ? (
                        selectedStaff.roles.map((role, role_no) => (
                          <Badge
                            key={role_no}
                            variant="outline"
                            className="border-slate-200 bg-white px-2 py-0 text-[11px] font-medium text-slate-700"
                          >
                            {roleDisplayName(role)}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs italic text-slate-400">Chưa phân vai trò</span>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-3.5 w-3.5 text-slate-400" />
                      <Label className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Chi nhánh phụ trách</Label>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedStaff.isSuperAdmin ? (
                        <Badge variant="outline" className="border-blue-200 bg-blue-50 px-2 py-0 text-[11px] font-bold text-blue-700">
                          TẤT CẢ CHI NHÁNH
                        </Badge>
                      ) : selectedStaff.branchNames && selectedStaff.branchNames.length > 0 ? (
                        selectedStaff.branchNames.map((branch, branch_no) => (
                          <Badge
                            key={branch_no}
                            variant="outline"
                            className="border-blue-100 bg-white px-2 py-0 text-[11px] font-medium text-blue-600"
                          >
                            {branch}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs italic text-slate-400">Chưa phân chi nhánh</span>
                      )}
                    </div>
                  </div>
                </div>
              </FormSection>

              {/* System Info */}
              <FormSection title="Thông tin hệ thống" icon={<History className="h-4 w-4 text-slate-500" />} className="h-fit md:col-span-2">
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-medium uppercase text-slate-500">Ngày tạo</Label>
                    <div className="text-xs font-medium text-slate-700">{formatVnDateTime(selectedStaff.createdAt)}</div>
                    <div className="text-[11px] font-medium italic text-slate-400">
                      Bởi: {trackingName(staffTracking?.created_by_staff_name)}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-medium uppercase text-slate-500">Cập nhật cuối</Label>
                    <div className="text-xs font-medium text-slate-700">
                      {selectedStaff.updatedAt ? formatVnDateTime(selectedStaff.updatedAt) : 'Chưa cập nhật'}
                    </div>
                    <div className="text-[11px] font-medium italic text-slate-400">
                      Bởi: {trackingName(staffTracking?.updated_by_staff_name)}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-medium uppercase text-slate-500">Đăng nhập cuối</Label>
                    <div className="text-xs font-medium text-slate-700">
                      {selectedStaff.lastLoginAt ? formatVnDateTime(selectedStaff.lastLoginAt) : 'Chưa đăng nhập'}
                    </div>
                  </div>
                </div>
              </FormSection>
            </div>
          )}
        </AdminDialog>
      </div>
    </AdminLayout>
  );
}
