import { useState, useEffect, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { request } from '@/lib/api/http';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { useStaffStore } from '@/store/staffStore';
import { useIsSuperAdmin, useHasStaffPermission } from '@/hooks/useStaffPermission';
import { ArrowLeft, FileText, Lock } from 'lucide-react';
import {
  MODULES,
  ACTIONS,
  MODULE_LABELS,
  ACTION_LABELS,
  APPLICABLE_ACTIONS,
  SHARED_MATRIX_ACTIONS,
  isSuperAdminOnlyAction,
  roleLevelLabel,
  roleDisplayName
} from './roleConstants';
import { addRequiredPermissions, removePermissionWithDependents } from '@shared/permission-rules';
import { formatVnDateTime } from '@/lib/format';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { notify } from '@/components/admin/common/notify';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ADMIN_BTN_OUTLINE, ADMIN_BTN_PRIMARY, ADMIN_CARD, ADMIN_TABLE_HEAD, ADMIN_TEXT } from '@/components/admin/common/adminTokens';

// Shorter column titles for the matrix head (the full wording stays in the tooltip and the screen-reader label)
const MATRIX_HEADER_LABELS: Record<string, string> = {
  toggle_status: 'Bật/tắt'
};

interface Role {
  id: number;
  name: string;
  description?: string;
  level: number;
  isSystem: boolean;
  staffCount?: number;
  permissionIds?: number[];
  createdAt?: string;
  created_by_staff_name?: string;
  updatedAt?: string;
  updated_by_staff_name?: string;
}

interface Permission {
  id: number;
  module: string;
  action: string;
  description?: string;
}

export default function RoleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const isSuperAdmin = useIsSuperAdmin();
  const hasPermission = useHasStaffPermission();
  // The server lets only the Super Admin create, edit and delete roles, so the page shows the same
  const canEditRole = isSuperAdmin && hasPermission('roles', 'edit');
  const canDeleteRole = isSuperAdmin && hasPermission('roles', 'delete');
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isSaveDialogOpen, setIsSaveDialogOpen] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();
  // Opens to read (a click on the list row); ?mode=edit (the pencil button) opens straight in edit mode
  const initialMode = searchParams.get('mode') === 'edit' ? 'edit' : 'view';
  const [isEditMode, setIsEditMode] = useState(canEditRole ? initialMode === 'edit' : false);
  const [dirty, setDirty] = useState(false);
  const [permissionIds, setPermissionIds] = useState<number[]>([]);
  // Name, description and level can be edited here too (a typo in a role name used to be unfixable)
  const [roleInfo, setRoleInfo] = useState({ name: '', description: '', level: '0' });
  // The role reply last copied into the state above: until the current reply is copied the page keeps its skeleton
  const [copiedRoleData, setCopiedRoleData] = useState<unknown>(undefined);
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  // Fetch role details
  const { data: roleData, isLoading: roleLoading } = useQuery({
    queryKey: ['role', id],
    queryFn: async () => {
      if (!id) return null;
      return request(`/api/admin/roles/${id}`);
    },
    enabled: !!id
  });

  // Fetch permissions
  const { data: permissionsData, isLoading: permissionsLoading } = useQuery({
    queryKey: ['permissions'],
    queryFn: async () => {
      return request('/api/admin/permissions');
    }
  });

  // Update role mutation
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {
      return request(`/api/admin/roles/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    },
    onSuccess: () => {
      notify.success('Đã lưu vai trò');
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      queryClient.invalidateQueries({ queryKey: ['role', id] });
      navigate('/roles');
    },
    onError: (err: any) => {
      notify.error(err, 'Không lưu được vai trò');
    }
  });

  // Delete role mutation
  const deleteMutation = useMutation({
    mutationFn: async (roleId: number) => {
      return request(`/api/admin/roles/${roleId}`, {
        method: 'DELETE'
      });
    },
    onSuccess: () => {
      notify.success('Đã xóa vai trò');
      setIsDeleteDialogOpen(false);
      navigate('/roles');
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err: any) => {
      notify.error(err, 'Không xóa được vai trò');
    }
  });

  const handleUpdate = () => {
    setIsSaveDialogOpen(true);
  };

  const confirmUpdate = async () => {
    if (!id) return;
    if (!roleInfo.name.trim()) {
      notify.error('Tên vai trò không được để trống');
      setIsSaveDialogOpen(false);
      return;
    }
    await updateMutation.mutateAsync({
      id: parseInt(id),
      data: {
        name: roleInfo.name.trim(),
        // An empty text is sent as it is, so the server clears the description (undefined would keep the old one)
        description: roleInfo.description.trim(),
        level: parseInt(roleInfo.level),
        permissionIds
      }
    });
    setIsSaveDialogOpen(false);
  };

  const handleDelete = () => {
    if (!id) return;
    deleteMutation.mutate(parseInt(id));
  };

  // Permissions the matrix does not show (older rows) are kept as they are; only known ones follow the dependency rules
  const applyKeys = (newKeys: string[]) => {
    const hiddenIds = permissionIds.filter((permissionId) => !keyById.has(permissionId));
    const knownIds = newKeys
      .map((key) => idByKey.get(key))
      .filter((permissionId): permissionId is number => typeof permissionId === 'number');
    setPermissionIds([...hiddenIds, ...knownIds]);
    setDirty(true);
  };

  const getSelectedKeys = (): string[] =>
    permissionIds.map((permissionId) => keyById.get(permissionId)).filter((key): key is string => Boolean(key));

  // Ticking a permission also ticks what it needs; unticking one also unticks what needs it
  const togglePermission = (permissionId: number) => {
    const key = keyById.get(permissionId);
    if (!isEditMode || !key) return;
    const selectedKeys = getSelectedKeys();
    if (selectedKeys.includes(key)) {
      applyKeys(removePermissionWithDependents(key, selectedKeys, allKeys));
    } else {
      applyKeys(addRequiredPermissions([...selectedKeys, key], allKeys));
    }
  };

  // Select all / clear all for a group of cells (one module row or one action column)
  const setGroupPermissions = (groupPermissionIds: number[], shouldGrant: boolean) => {
    if (!isEditMode || groupPermissionIds.length === 0) return;
    const groupKeys = groupPermissionIds
      .map((permissionId) => keyById.get(permissionId))
      .filter((key): key is string => Boolean(key));
    let nextKeys = getSelectedKeys();
    if (shouldGrant) {
      nextKeys = addRequiredPermissions([...nextKeys, ...groupKeys], allKeys);
    } else {
      for (const key of groupKeys) {
        nextKeys = removePermissionWithDependents(key, nextKeys, allKeys);
      }
    }
    applyKeys(nextKeys);
  };

  const getRowPermissionIds = (module: string): number[] => {
    const rowIds: number[] = [];
    (APPLICABLE_ACTIONS[module] || []).forEach((action) => {
      if (isSuperAdminOnlyAction(module, action)) return;
      const permissionId = getPermissionId(module, action);
      if (typeof permissionId === 'number') rowIds.push(permissionId);
    });
    return rowIds;
  };

  const getColumnPermissionIds = (action: string): number[] => {
    const columnIds: number[] = [];
    MODULES.forEach((module) => {
      if (!isActionApplicable(module, action) || isSuperAdminOnlyAction(module, action)) return;
      const permissionId = getPermissionId(module, action);
      if (typeof permissionId === 'number') columnIds.push(permissionId);
    });
    return columnIds;
  };

  const areAllGranted = (groupPermissionIds: number[]) =>
    groupPermissionIds.length > 0 && groupPermissionIds.every((permissionId) => permissionIds.includes(permissionId));

  // true = all ticked, 'indeterminate' = some ticked, false = none
  const groupCheckedState = (groupPermissionIds: number[]): boolean | 'indeterminate' => {
    if (areAllGranted(groupPermissionIds)) return true;
    return groupPermissionIds.some((permissionId) => permissionIds.includes(permissionId)) ? 'indeterminate' : false;
  };

  const handleEditMode = () => {
    setIsEditMode(true);
    setSearchParams({ mode: 'edit' });
  };

  const handleCancelEdit = () => {
    setIsEditMode(false);
    setSearchParams({ mode: 'view' });
    setDirty(false);
    // Reset permissionIds to original
    const role = (roleData as any)?.role;
    if (role) setRoleInfo({ name: role.name || '', description: role.description || '', level: String(role.level ?? 0) });
    if (role?.permissionIds) {
      setPermissionIds(role.permissionIds);
    } else if (role?.permissions) {
      const ids = role.permissions.map((p: any) => p.id);
      setPermissionIds(ids);
    }
  };

  // Update permissionIds when role data changes
  useEffect(() => {
    const role = (roleData as any)?.role;
    if (role) setRoleInfo({ name: role.name || '', description: role.description || '', level: String(role.level ?? 0) });
    if (role?.permissionIds) {
      setPermissionIds(role.permissionIds);
      setDirty(false);
    } else if (role?.permissions) {
      const ids = role.permissions.map((p: any) => p.id);
      setPermissionIds(ids);
      setDirty(false);
    }
    setCopiedRoleData(roleData);
  }, [roleData]);

  const role = (roleData as any)?.role;
  // Skeleton until the role is first copied into the form state and the permission list is known, so the boxes never
  // show unticked / "missing" for a frame before the real values. Only the first copy counts: a refetch after a save
  // must not swap the page for the skeleton (that lost the scroll position).
  const pageLoading = roleLoading || permissionsLoading || (Boolean(roleData) && copiedRoleData === undefined);

  // Measure header height after render (the header appears only once the page has loaded)
  useEffect(() => {
    if (!headerRef.current) return;
    const observer = new ResizeObserver(() => {
      if (headerRef.current) {
        setHeaderHeight(headerRef.current.offsetHeight);
      }
    });
    observer.observe(headerRef.current);
    return () => observer.disconnect();
  }, [role, pageLoading]);
  let permissions = (permissionsData as any)?.permissions || [];

  // Fallback: use permissions from selected role if global permissions list is empty
  if (permissions.length === 0 && role?.permissions) {
    permissions = role.permissions;
  }

  // Build permission map for quick lookup
  const permissionMap = new Map(permissions.map((p: Permission) => [`${p.module}_${p.action}`, p.id]));

  const getPermissionId = (module: string, action: string) => {
    return permissionMap.get(`${module}_${action}`);
  };

  // "module:action" <-> id, for the dependency rules
  const keyById = new Map<number, string>();
  const idByKey = new Map<string, number>();
  permissions.forEach((permission: Permission) => {
    keyById.set(permission.id, `${permission.module}:${permission.action}`);
    idByKey.set(`${permission.module}:${permission.action}`, permission.id);
  });
  const allKeys = Array.from(idByKey.keys());

  // Cells of the matrix with no permission row in the database (the default roles were not set up after an update)
  const missingPermissionKeys: string[] = [];
  if ((permissionsData as any)?.permissions?.length) {
    MODULES.forEach((module) => {
      (APPLICABLE_ACTIONS[module] || []).forEach((action) => {
        if (typeof getPermissionId(module, action) !== 'number') missingPermissionKeys.push(`${module}:${action}`);
      });
    });
  }

  const isActionApplicable = (module: string, action: string) => {
    return APPLICABLE_ACTIONS[module]?.includes(action) || false;
  };

  // Calculate visible actions - hide columns that have no applicable modules
  const visibleActions = useMemo(() => {
    const applicableActions = ACTIONS.filter((action) => {
      return MODULES.some((module) => APPLICABLE_ACTIONS[module]?.includes(action));
    });
    // "lock" is an account action: show it next to "reset_password" instead of after the check-in columns
    const withoutLock = applicableActions.filter((action) => action !== 'lock');
    if (!applicableActions.includes('lock')) return withoutLock;
    const resetIndex = withoutLock.indexOf('reset_password');
    if (resetIndex === -1) return [...withoutLock, 'lock'];
    return [...withoutLock.slice(0, resetIndex + 1), 'lock', ...withoutLock.slice(resetIndex + 1)];
  }, []);

  // The matrix shows the actions most modules share as columns; an action only one or two modules have (export, scan,
  // lock ...) is ticked in the module's "Quyền riêng" cell instead, so the table fits a 1366 px screen without scrolling
  const matrixActions = useMemo(() => visibleActions.filter((action) => SHARED_MATRIX_ACTIONS.includes(action)), [visibleActions]);
  const ownActionsOf = (module: string) =>
    visibleActions.filter((action) => !SHARED_MATRIX_ACTIONS.includes(action) && isActionApplicable(module, action));

  /** The tick box of one permission (module + action), the same in a matrix cell and in the "Quyền riêng" cell */
  const permissionCheckbox = (module: string, action: string) => {
    // The server lets only the Super Admin do these, whatever a role holds: a lock instead of a box nobody should tick
    if (isSuperAdminOnlyAction(module, action)) {
      return (
        <span
          className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-semibold text-slate-500"
          title="Chỉ siêu quản trị làm được việc này, vai trò không cấp được"
          aria-label={`${MODULE_LABELS[module] || module}: ${ACTION_LABELS[action] || action} — chỉ siêu quản trị`}
        >
          <Lock className="h-3 w-3" /> SA
        </span>
      );
    }
    const permissionId = getPermissionId(module, action);
    const checked = typeof permissionId === 'number' ? permissionIds.includes(permissionId) : false;
    const isMissing = typeof permissionId !== 'number';
    return (
      <Checkbox
        checked={checked}
        onCheckedChange={() => {
          if (typeof permissionId === 'number') {
            togglePermission(permissionId);
          }
        }}
        disabled={!isEditMode || isMissing}
        title={isMissing ? 'Quyền này chưa có trong hệ thống. Bấm "Khởi tạo vai trò mặc định" ở trang Vai trò.' : undefined}
        aria-label={`${MODULE_LABELS[module] || module}: ${ACTION_LABELS[action] || action}`}
        className="data-[state=checked]:bg-blue-600 data-[state=checked]:border-blue-600"
      />
    );
  };

  // Why "Xóa vai trò" is greyed out, or '' when the role can be deleted
  const deleteBlockReason = !canDeleteRole
    ? 'Chỉ siêu quản trị được xóa vai trò'
    : (role?.staffCount || 0) > 0
      ? `Đang giao cho ${role.staffCount} nhân viên: gỡ vai trò khỏi họ trước khi xóa`
      : '';

  const handleLogout = () => {
    clearStaff();
    navigate('/login');
  };

  if (pageLoading) {
    return (
      <AdminLayout
        active={'roles' as any}
        setActive={() => {}}
        adminEmailState={staff?.email || 'admin@email.com'}
        handleLogout={handleLogout}
        fullWidth
      >
        <div className={ADMIN_CARD}>
          <TableSkeleton rows={4} />
        </div>
      </AdminLayout>
    );
  }

  if (!role) {
    return (
      <AdminLayout
        active={'roles' as any}
        setActive={() => {}}
        adminEmailState={staff?.email || 'admin@email.com'}
        handleLogout={handleLogout}
        fullWidth
      >
        <div className={ADMIN_CARD}>
          <EmptyState title="Không tìm thấy vai trò" />
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout
      active={'roles' as any}
      setActive={() => {}}
      adminEmailState={staff?.email || 'admin@email.com'}
      handleLogout={handleLogout}
      fullWidth
    >
      <div className="space-y-4">
        {/* Sticky Tier 1 Header */}
        <div
          ref={headerRef}
          className="sticky top-0 z-20 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-sm backdrop-blur"
        >
          {/* "Quay lại" has its own row, so the title and description keep the full width (a phone too) */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/roles')}
            className="-ml-2 mb-2 h-8 rounded-xl px-2 text-slate-600"
          >
            <ArrowLeft className="mr-1 h-4 w-4" />
            Quay lại
          </Button>
          <div className="flex flex-wrap justify-between items-center gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {isEditMode ? (
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <Label htmlFor="fmi_role_name" className="text-xs text-slate-500">Tên vai trò *</Label>
                    <Input
                      id="fmi_role_name"
                      // A default role keeps its stored name (sent unchanged); staff read its Vietnamese name
                      value={role.isSystem ? roleDisplayName(roleInfo.name) : roleInfo.name}
                      onChange={(e) => {
                        setRoleInfo({ ...roleInfo, name: e.target.value });
                        setDirty(true);
                      }}
                      className="h-9 w-56 mt-1"
                      disabled={role.isSystem}
                      title={role.isSystem ? 'Không đổi tên được vai trò mặc định' : undefined}
                    />
                  </div>
                  <div>
                    <Label htmlFor="fmi_role_description" className="text-xs text-slate-500">Mô tả</Label>
                    <Input
                      id="fmi_role_description"
                      value={roleInfo.description}
                      onChange={(e) => {
                        setRoleInfo({ ...roleInfo, description: e.target.value });
                        setDirty(true);
                      }}
                      className="h-9 w-72 mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-slate-500">Cấp độ</Label>
                    <Select
                      value={roleInfo.level}
                      onValueChange={(value) => {
                        setRoleInfo({ ...roleInfo, level: value });
                        setDirty(true);
                      }}
                    >
                      <SelectTrigger className="h-9 w-40 mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="0">{roleLevelLabel(0)}</SelectItem>
                        <SelectItem value="1">{roleLevelLabel(1)}</SelectItem>
                        <SelectItem value="2">{roleLevelLabel(2)}</SelectItem>
                        {/* Older roles can hold a level outside 0-2; keep it selectable so it is shown and not changed */}
                        {!['0', '1', '2'].includes(roleInfo.level) && (
                          <SelectItem value={roleInfo.level}>{roleLevelLabel(Number(roleInfo.level))}</SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  <span className="text-xs text-slate-400 pb-2">{role.staffCount || 0} nhân viên</span>
                  {role.isSystem && (
                    <span className="mb-2">
                      <StatusBadge tone="warning">Vai trò mặc định</StatusBadge>
                    </span>
                  )}
                </div>
              ) : (
                <div>
                  <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2">
                    {roleDisplayName(role.name)}
                    {role.isSystem && (
                      <StatusBadge tone="warning">Vai trò mặc định</StatusBadge>
                    )}
                  </h3>
                  {role.description && <p className="text-xs text-slate-500 mt-0.5">{role.description}</p>}
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-xs text-slate-400">
                      Cấp độ: {roleLevelLabel(role.level)} · {role.staffCount || 0} nhân viên
                    </span>
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              {isEditMode ? (
                <>
                  <Button
                    variant="outline"
                    onClick={handleCancelEdit}
                    disabled={updateMutation.isPending}
                    className={ADMIN_BTN_OUTLINE}
                  >
                    {ADMIN_TEXT.cancel}
                  </Button>
                  <Button
                    onClick={handleUpdate}
                    disabled={!dirty || updateMutation.isPending}
                    className={`${ADMIN_BTN_PRIMARY} disabled:opacity-50`}
                  >
                    {updateMutation.isPending ? 'Đang lưu...' : 'Lưu'}
                  </Button>
                </>
              ) : (
                // Greyed out with the reason instead of hidden, so staff know the button exists
                <span title={canEditRole ? undefined : 'Chỉ siêu quản trị được sửa vai trò'}>
                  <Button variant="outline" onClick={handleEditMode} disabled={!canEditRole} className={`${ADMIN_BTN_OUTLINE} disabled:opacity-50`}>
                    {ADMIN_TEXT.edit}
                  </Button>
                </span>
              )}
              {!role.isSystem && (
                <span title={deleteBlockReason || undefined}>
                  <Button
                    variant="outline"
                    onClick={() => setIsDeleteDialogOpen(true)}
                    disabled={deleteMutation.isPending || Boolean(deleteBlockReason)}
                    className="h-10 rounded-xl border-red-200 px-4 text-sm font-medium text-red-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                  >
                    Xóa vai trò
                  </Button>
                </span>
              )}
            </div>
          </div>
        </div>

        {missingPermissionKeys.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Có {missingPermissionKeys.length} quyền chưa có trong hệ thống nên các ô đó không đánh dấu được. Vào trang Vai trò và bấm
            "Khởi tạo vai trò mặc định" để thêm.
          </div>
        )}

        {/* Permission Matrix */}
        <div className={`${ADMIN_CARD} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              {/* Sticky Table Head */}
              <thead className={ADMIN_TABLE_HEAD}>
                <tr>
                  <th className="sticky left-0 z-10 bg-slate-50 px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase tracking-wide whitespace-nowrap min-w-[130px] border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                    Chức năng
                  </th>
                  {matrixActions.map((action) => (
                    <th
                      key={action}
                      title={ACTION_LABELS[action] || action}
                      className="px-2 py-3 text-center text-xs font-bold text-slate-500 min-w-[72px] max-w-[96px] align-middle leading-tight border-r border-slate-200 last:border-r-0"
                    >
                      {MATRIX_HEADER_LABELS[action] || ACTION_LABELS[action] || action}
                    </th>
                  ))}
                  <th className="px-3 py-3 text-left text-xs font-bold text-slate-500 min-w-[220px] align-middle border-r border-slate-200">
                    Quyền riêng
                  </th>
                  <th className="px-2 py-3 text-center text-xs font-bold text-slate-500 whitespace-nowrap min-w-[80px]">
                    Cả hàng
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {MODULES.map((module) => (
                  <tr key={module} className="group hover:bg-slate-50/75 transition-colors">
                    <td className="sticky left-0 z-10 bg-white group-hover:bg-slate-50 px-4 py-2.5 font-semibold text-slate-800 text-xs sm:text-sm whitespace-nowrap border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                      {MODULE_LABELS[module] || module}
                    </td>
                    {matrixActions.map((action) => (
                      <td key={action} className="px-2 py-2.5 text-center whitespace-nowrap border-r border-slate-100 last:border-r-0">
                        {isActionApplicable(module, action) ? (
                          <div className="flex items-center justify-center">{permissionCheckbox(module, action)}</div>
                        ) : (
                          <span className="text-slate-300 font-medium select-none">-</span>
                        )}
                      </td>
                    ))}
                    {/* Permissions only this module has: one labelled tick box each */}
                    <td className="px-3 py-2 border-r border-slate-100">
                      {ownActionsOf(module).length ? (
                        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                          {ownActionsOf(module).map((action) => (
                            <label key={action} className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                              {permissionCheckbox(module, action)}
                              <span className="whitespace-nowrap">{ACTION_LABELS[action] || action}</span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-300 font-medium select-none">-</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-center whitespace-nowrap">
                      <Checkbox
                        checked={groupCheckedState(getRowPermissionIds(module))}
                        onCheckedChange={() =>
                          setGroupPermissions(getRowPermissionIds(module), !areAllGranted(getRowPermissionIds(module)))
                        }
                        disabled={!isEditMode}
                        aria-label={`Chọn tất cả quyền của ${MODULE_LABELS[module] || module}`}
                        className="data-[state=checked]:bg-blue-600 data-[state=checked]:border-blue-600"
                      />
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50">
                  <td className="sticky left-0 z-10 bg-slate-50 px-4 py-2.5 font-semibold text-slate-800 text-xs sm:text-sm whitespace-nowrap border-r border-slate-200">
                    Cả cột
                  </td>
                  {matrixActions.map((action) => (
                    <td key={action} className="px-2 py-2.5 text-center whitespace-nowrap border-r border-slate-100">
                      <Checkbox
                        checked={groupCheckedState(getColumnPermissionIds(action))}
                        onCheckedChange={() =>
                          setGroupPermissions(getColumnPermissionIds(action), !areAllGranted(getColumnPermissionIds(action)))
                        }
                        disabled={!isEditMode}
                        aria-label={`Chọn tất cả chức năng cho quyền ${ACTION_LABELS[action] || action}`}
                        className="data-[state=checked]:bg-blue-600 data-[state=checked]:border-blue-600"
                      />
                    </td>
                  ))}
                  <td className="border-r border-slate-100" />
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          <p className="flex items-center gap-1.5 border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
            <span className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-semibold text-slate-500">
              <Lock className="h-3 w-3" /> SA
            </span>
            Chỉ siêu quản trị làm được (vai trò, thêm / ẩn / xóa chi nhánh, đặt lại mật khẩu nhân viên); vai trò không cấp được.
          </p>
        </div>

        {/* Role Info Section - shown in view and edit mode */}
        {role && (
          <Card className={`mt-4 ${ADMIN_CARD}`}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-800">
                <FileText className="h-4 w-4 text-slate-500" /> Thông tin vai trò
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-slate-500">Ngày tạo</Label>
                  <div className="text-sm">
                    {formatVnDateTime(role.createdAt)}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-slate-500">Tạo bởi</Label>
                  <div className="text-sm">{role.created_by_staff_name || '-'}</div>
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-slate-500">Cập nhật lần cuối</Label>
                  <div className="text-sm">
                    {formatVnDateTime(role.updatedAt)}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-slate-500">Cập nhật bởi</Label>
                  <div className="text-sm">{role.updated_by_staff_name || '-'}</div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Delete Dialog */}
        <ConfirmDialog
          open={isDeleteDialogOpen}
          onOpenChange={setIsDeleteDialogOpen}
          variant="danger"
          title="Xóa vai trò"
          description={<>Bạn có chắc chắn muốn xóa vai trò "{roleDisplayName(role.name)}"? Bạn có thể khôi phục lại từ mục "Vai trò đã xóa".</>}
          onConfirm={handleDelete}
          busy={deleteMutation.isPending}
        />

        {/* Save Confirm Dialog */}
        <ConfirmDialog
          open={isSaveDialogOpen}
          onOpenChange={setIsSaveDialogOpen}
          variant="info"
          title="Xác nhận lưu thay đổi"
          description={<>Bạn có chắc chắn muốn lưu thay đổi quyền cho vai trò "{roleDisplayName(role.name)}"?</>}
          confirmText={ADMIN_TEXT.save}
          onConfirm={confirmUpdate}
          busy={updateMutation.isPending}
        />
      </div>
    </AdminLayout>
  );
}
