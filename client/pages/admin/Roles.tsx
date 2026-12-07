import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { Search, RefreshCw, Trash2, Plus } from 'lucide-react';
import { request } from '@/lib/api/http';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { useStaffStore } from '@/store/staffStore';
import { useNavigate } from 'react-router-dom';
import { ConfirmDeleteDialog } from '@/components/admin/dialogs/ConfirmDeleteDialog';
import { formatVnDate } from '@/lib/format';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { FormField } from '@/components/admin/common/FormField';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_INPUT
} from '@/components/admin/common/adminTokens';
import { roleDisplayName, permissionLabel, roleLevelLabel, TOTAL_APPLICABLE_PERMISSIONS } from './roleConstants';

interface Role {
  id: number;
  name: string;
  description?: string;
  level: number;
  isSystem: boolean;
  staffCount?: number;
  /** How many grantable permissions the role holds (counted by the server) */
  permissionCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export default function RolesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const permissions = useStaffPermissions();
  const isSuperAdmin = useIsSuperAdmin();

  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [roleToDelete, setRoleToDelete] = useState<Role | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [localSearchQuery, setLocalSearchQuery] = useState('');

  const handleSearchRole = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSearchQuery(localSearchQuery);
  };
  const [showSystemOnly, setShowSystemOnly] = useState(false);

  // Form state for create
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    level: '0'
  });

  // Fetch roles
  const { data: rolesData, isFetching: rolesLoading } = useQuery({
    queryKey: ['roles', searchQuery, showSystemOnly],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set('pageSize', '100');
      if (searchQuery) params.set('q', searchQuery);
      if (showSystemOnly) params.set('isSystem', 'true');
      return request(`/api/admin/roles?${params.toString()}`);
    }
  });

  // Create role mutation
  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      return request('/api/admin/roles', {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },
    onSuccess: (data: any) => {
      notify.created('vai trò');
      setIsCreateDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err: any) => {
      notify.error(err, 'Không tạo được vai trò');
    }
  });

  // Delete role mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      return request(`/api/admin/roles/${id}`, {
        method: 'DELETE'
      });
    },
    onSuccess: () => {
      notify.deleted('vai trò');
      setIsDeleteDialogOpen(false);
      setRoleToDelete(null);
      queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err: any) => {
      notify.error(err, 'Không xóa được vai trò');
    }
  });

  // DEFAULT ROLES: the changes are shown first, the seed runs only after the Super Admin confirms
  const [seedPlan, setSeedPlan] = useState<RoleSeedPlan | null>(null);
  const [isLoadingSeedPlan, setIsLoadingSeedPlan] = useState(false);

  // The run carries the version of the preview shown: when the roles changed since, the server answers 409 and the
  // dialog shows the new preview, so what runs is always what the Super Admin read
  const seedMutation = useMutation({
    mutationFn: async (version: string) => {
      return request<{ message?: string; changes?: RoleSeedPlan }>('/api/admin/setup/seed-roles', {
        method: 'POST',
        body: JSON.stringify({ confirm: true, version })
      });
    },
    onSuccess: (response) => {
      notify.success(response?.changes?.unchanged ? 'Vai trò mặc định đã đúng, không có thay đổi' : 'Đã khởi tạo vai trò mặc định');
      setSeedPlan(null);
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      queryClient.invalidateQueries({ queryKey: ['permissions'] });
    },
    onError: (err: any) => {
      notify.error(err, 'Không khởi tạo được vai trò mặc định');
      if (String(err?.message || '').includes(STALE_SEED_TEXT)) void handleSeed();
    }
  });

  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      level: '0'
    });
  };

  const handleCreate = () => {
    createMutation.mutate({
      name: formData.name,
      description: formData.description,
      level: parseInt(formData.level),
      permissionIds: []
    });
  };

  const handleDelete = () => {
    if (!roleToDelete) return;
    deleteMutation.mutate(roleToDelete.id);
  };

  const handleSeed = async () => {
    setIsLoadingSeedPlan(true);
    try {
      const response: any = await request('/api/admin/setup/seed-roles/preview');
      setSeedPlan(response.plan);
    } catch (err) {
      notify.error(err, 'Không đọc được danh sách thay đổi');
    } finally {
      setIsLoadingSeedPlan(false);
    }
  };

  const handleLogout = () => {
    clearStaff();
    navigate('/login');
  };

  const roles = (rolesData as any)?.items || [];
  const isCreateDirty = formData.name.trim() !== '' || formData.description.trim() !== '' || formData.level !== '0';

  return (
    <AdminLayout
      active={'roles' as any}
      setActive={() => {}}
      adminEmailState={staff?.email || 'admin@email.com'}
      handleLogout={handleLogout}
    >
      {seedMutation.isPending && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-white/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-lg font-semibold text-slate-700 animate-pulse">Đang khởi tạo vai trò mặc định...</p>
          </div>
        </div>
      )}
      <div className="space-y-6">
        <PageHeader title="Quyền & vai trò" description={`Tổng cộng ${roles.length} vai trò trong hệ thống`} />

        {/* TOOLBAR */}
        <div className={`${ADMIN_CARD} flex flex-col items-start justify-between gap-4 p-4 xl:flex-row xl:items-center`}>
          <form onSubmit={handleSearchRole} className="flex w-full gap-2 xl:w-auto">
            <div className="relative w-[320px] max-w-full">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="text"
                placeholder="Tìm theo tên vai trò..."
                value={localSearchQuery}
                onChange={(e) => setLocalSearchQuery(e.target.value)}
                className={`${ADMIN_INPUT} pl-10`}
              />
            </div>
            <Button type="submit" className={`${ADMIN_BTN_PRIMARY} shrink-0 gap-1.5`}>
              <Search className="h-4 w-4" /> Tìm kiếm
            </Button>
          </form>

          <div className="flex w-full flex-wrap items-center justify-start gap-2.5 xl:w-auto xl:justify-end">
            {hasPermission('roles', 'view_deleted') && (
              <Button variant="outline" onClick={() => navigate('/deleted/roles')} className={`${ADMIN_BTN_OUTLINE} gap-2`}>
                <Trash2 className="h-4 w-4" />
                <span className="hidden sm:inline">Xem đã xóa</span>
              </Button>
            )}

            {isSuperAdmin && (
              <Button
                variant="outline"
                onClick={handleSeed}
                disabled={seedMutation.isPending || isLoadingSeedPlan}
                className={ADMIN_BTN_OUTLINE}
              >
                {seedMutation.isPending ? 'Đang khởi tạo...' : isLoadingSeedPlan ? 'Đang kiểm tra...' : 'Khởi tạo vai trò mặc định'}
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={() => queryClient.invalidateQueries({ queryKey: ['roles'] })}
              className={`${ADMIN_BTN_OUTLINE} gap-2`}
            >
              <RefreshCw className="h-4 w-4" /> Làm mới
            </Button>

            {isSuperAdmin && hasPermission('roles', 'create') && (
              <Button
                onClick={() => {
                  resetForm();
                  setIsCreateDialogOpen(true);
                }}
                className={`${ADMIN_BTN_PRIMARY} gap-2`}
              >
                <Plus className="h-4 w-4" /> Thêm vai trò
              </Button>
            )}
          </div>
        </div>

        <div className={`${ADMIN_CARD} overflow-hidden`}>
          {rolesLoading ? (
            <TableSkeleton />
          ) : (
            <Table className="min-w-[1000px] table-fixed">
              {/* Fixed widths per column (816 px in all); the description takes whatever is left, about 240 px on a
                  1366 px screen. There is no level column: a default role is named after its level, so the level is
                  shown under the name only when it differs. Created and updated dates share one column. */}
              <colgroup>
                <col className="w-[260px]" />
                <col className="w-[110px]" />
                <col className="w-[96px]" />
                <col className="w-[110px]" />
                <col />
                <col className="w-[130px]" />
                <col className="w-[110px]" />
              </colgroup>
              <TableHeader className={ADMIN_TABLE_HEAD}>
                <TableRow className="hover:bg-transparent">
                  <TableHead className={ADMIN_TH}>Tên vai trò</TableHead>
                  <TableHead className={ADMIN_TH}>Loại</TableHead>
                  <TableHead className={`text-right ${ADMIN_TH}`}>Nhân viên</TableHead>
                  <TableHead className={ADMIN_TH}>Quyền</TableHead>
                  <TableHead className={ADMIN_TH}>Mô tả</TableHead>
                  <TableHead className={ADMIN_TH}>Thời gian</TableHead>
                  <TableHead className={`text-right ${ADMIN_TH}`}>Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {roles.map((role: Role) => (
                  <TableRow key={role.id} className="cursor-pointer" onClick={() => navigate(`/roles/${role.id}`)}>
                    <TableCell className="font-medium">
                      <span className="block truncate" title={roleDisplayName(role.name)}>
                        {roleDisplayName(role.name)}
                      </span>
                      {roleLevelLabel(role.level) !== roleDisplayName(role.name) && (
                        <span className="block truncate text-xs font-normal text-slate-500">
                          Cấp độ: {roleLevelLabel(role.level)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {role.isSystem ? (
                        <StatusBadge tone="neutral">Mặc định</StatusBadge>
                      ) : (
                        <StatusBadge tone="info">Tùy chỉnh</StatusBadge>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{role.staffCount || 0}</TableCell>
                    <TableCell>
                      Quyền: {role.permissionCount || 0}/{TOTAL_APPLICABLE_PERMISSIONS}
                    </TableCell>
                    <TableCell className="whitespace-normal text-slate-600">
                      <span className="line-clamp-2" title={role.description || ''}>
                        {role.description || '-'}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs leading-snug text-slate-600">
                      <span className="block">Tạo {formatVnDate(role.createdAt)}</span>
                      <span className="block text-slate-400">Sửa {formatVnDate(role.updatedAt)}</span>
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <RowActions>
                        <RowActionButton action="view" onClick={() => navigate(`/roles/${role.id}?mode=view`)} />
                        {!role.isSystem && isSuperAdmin && hasPermission('roles', 'edit') && (
                          <RowActionButton action="edit" onClick={() => navigate(`/roles/${role.id}?mode=edit`)} />
                        )}
                        {!role.isSystem && isSuperAdmin && hasPermission('roles', 'delete') && (
                          <RowActionButton
                            action="delete"
                            onClick={() => {
                              if ((role.staffCount || 0) > 0) {
                                notify.error(`Không xóa được vai trò này vì đã được giao cho ${role.staffCount} nhân viên`);
                                return;
                              }
                              setRoleToDelete(role);
                              setIsDeleteDialogOpen(true);
                            }}
                          />
                        )}
                      </RowActions>
                    </TableCell>
                  </TableRow>
                ))}
                {roles.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={8} className="p-0">
                      {searchQuery ? (
                        <EmptyState
                          title="Không có vai trò khớp tìm kiếm"
                          action={
                            <ClearFiltersButton
                              onClick={() => {
                                setLocalSearchQuery('');
                                setSearchQuery('');
                              }}
                            />
                          }
                        />
                      ) : (
                        <EmptyState title="Chưa có vai trò nào" />
                      )}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </div>

        {/* CREATE DIALOG */}
        <AdminDialog
          open={isCreateDialogOpen}
          onClose={() => setIsCreateDialogOpen(false)}
          title="Thêm vai trò"
          size="sm"
          mode="form"
          dirty={isCreateDirty}
          busy={createMutation.isPending}
          footer={
            <AdminDialogFooter
              onCancel={() => setIsCreateDialogOpen(false)}
              onSubmit={handleCreate}
              submitText="Thêm vai trò"
              busy={createMutation.isPending}
            />
          }
        >
          <div className="space-y-4">
            <FormField label="Tên vai trò" required>
              <Input
                className={ADMIN_INPUT}
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </FormField>
            <FormField label="Mô tả">
              <Input
                className={ADMIN_INPUT}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              />
            </FormField>
            <FormField label="Cấp độ">
              <Select value={formData.level} onValueChange={(v) => setFormData({ ...formData, level: v })}>
                <SelectTrigger className={ADMIN_INPUT}>
                  <SelectValue placeholder="Chọn cấp độ" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">{roleLevelLabel(0)}</SelectItem>
                  <SelectItem value="1">{roleLevelLabel(1)}</SelectItem>
                  <SelectItem value="2">{roleLevelLabel(2)}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          </div>
        </AdminDialog>

        {/* SEED CONFIRMATION: what each default role gains and loses compared with now */}
        <AdminDialog
          open={seedPlan !== null}
          onClose={() => setSeedPlan(null)}
          title="Khởi tạo vai trò mặc định"
          subtitle="Đặt lại quyền của 3 vai trò mặc định theo bảng quyền chuẩn. Vai trò bạn tự tạo không bị đổi, và nhân viên vẫn giữ vai trò đang được giao."
          size="lg"
          busy={seedMutation.isPending}
          footer={
            <AdminDialogFooter
              onCancel={() => setSeedPlan(null)}
              onSubmit={() => {
                if (!seedPlan) return;
                // Nothing to change: closing is all there is to do
                if (seedPlan.unchanged) setSeedPlan(null);
                else seedMutation.mutate(seedPlan.version);
              }}
              submitText={seedPlan?.unchanged ? 'Đóng' : 'Xác nhận khởi tạo'}
              busy={seedMutation.isPending}
            />
          }
        >
          {seedPlan && <RoleSeedPlanView plan={seedPlan} />}
        </AdminDialog>

        {/* DELETE DIALOG */}
        <ConfirmDeleteDialog
          isOpen={isDeleteDialogOpen}
          onOpenChange={setIsDeleteDialogOpen}
          description={<>Bạn có chắc chắn muốn xóa vai trò "{roleToDelete?.name}"? Bạn có thể khôi phục lại từ mục "Xem đã xóa".</>}
          onConfirm={handleDelete}
          isDeleting={deleteMutation.isPending}
        />
      </div>
    </AdminLayout>
  );
}

// ==================== SEED PREVIEW ====================

/** What "Khởi tạo vai trò mặc định" would change (GET /api/admin/setup/seed-roles/preview) */
/** Part of the server's 409 message when the roles changed after the preview (server/routes/admin/setup.ts) */
const STALE_SEED_TEXT = 'đã thay đổi từ lúc xem trước';

interface RoleSeedPlan {
  /** The database state the preview was made from; sent back with the confirmation */
  version: string;
  permissionsAdded: string[];
  permissionDescriptionsUpdated: string[];
  roles: Array<{
    name: string;
    description: string;
    exists: boolean;
    deleted: boolean;
    added: string[];
    removed: string[];
    descriptionChanged: boolean;
    levelChanged: boolean;
  }>;
  unchanged: boolean;
}

/** One list of permissions (added or taken away), or nothing when empty */
function PermissionChangeList({ title, keys, tone }: { title: string; keys: string[]; tone: 'add' | 'remove' }) {
  if (!keys.length) return null;
  const color = tone === 'add' ? 'text-emerald-700' : 'text-rose-700';
  return (
    <div>
      <p className={`text-xs font-semibold ${color}`}>
        {title} ({keys.length})
      </p>
      <ul className="mt-1 grid grid-cols-1 gap-x-4 gap-y-0.5 text-sm text-slate-700 sm:grid-cols-2">
        {keys.map((key) => (
          <li key={key}>
            {tone === 'add' ? '+ ' : '− '}
            {permissionLabel(key)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The confirmation body: per default role, the permissions it gains and loses */
function RoleSeedPlanView({ plan }: { plan: RoleSeedPlan }) {
  if (plan.unchanged) {
    return <p className="text-sm text-slate-600">Quyền của 3 vai trò mặc định đã đúng bảng chuẩn, không có thay đổi.</p>;
  }
  return (
    <div className="space-y-4">
      {plan.roles.map((role) => {
        const nothing = role.exists && !role.added.length && !role.removed.length && !role.descriptionChanged && !role.levelChanged;
        return (
          <div key={role.name} className="rounded-xl border border-slate-200 p-4">
            <p className="font-semibold text-slate-800">
              {roleDisplayName(role.name)}{' '}
              <span className="text-xs text-slate-400">({role.name})</span>
              {!role.exists && <span className="ml-2 text-xs font-semibold text-blue-600">Thêm vai trò</span>}
              {role.deleted && <span className="ml-2 text-xs font-semibold text-amber-600">Đang ở mục đã xóa</span>}
            </p>
            {nothing ? (
              <p className="mt-1 text-sm text-slate-500">Không thay đổi.</p>
            ) : (
              <div className="mt-2 space-y-2">
                <PermissionChangeList title="Thêm quyền" keys={role.added} tone="add" />
                <PermissionChangeList title="Bỏ quyền" keys={role.removed} tone="remove" />
                {(role.descriptionChanged || role.levelChanged) && (
                  <p className="text-xs text-slate-500">Cập nhật mô tả / cấp độ: {role.description}</p>
                )}
              </div>
            )}
          </div>
        );
      })}
      {(plan.permissionsAdded.length > 0 || plan.permissionDescriptionsUpdated.length > 0) && (
        <p className="text-xs text-slate-500">
          Danh sách quyền: thêm {plan.permissionsAdded.length} quyền mới, cập nhật mô tả {plan.permissionDescriptionsUpdated.length}{' '}
          quyền.
        </p>
      )}
    </div>
  );
}
