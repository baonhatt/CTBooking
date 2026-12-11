import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useHasStaffPermission, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { MoreHorizontal, Plus, ShieldCheck, Trash2 } from 'lucide-react';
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
import { AdminFilterBar, FilterSearch, FilterSegment } from '@/components/admin/common/AdminFilterBar';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import { useListFilters } from '@/components/admin/common/useListFilters';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_INPUT,
  ADMIN_COL_NUM,
  ADMIN_COL_TEXT,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { roleDisplayName, permissionLabel, roleLevelLabel, TOTAL_APPLICABLE_PERMISSIONS } from './roleConstants';
import { fold_search_text } from '@/lib/search-text';

// The roles list. There are only a few roles, so all of them are read at once (pageSize 100) and searched, filtered
// and sorted here: the search then also finds a default role by its Vietnamese name ("Quản lý rạp" = manager),
// which the server only knows by its stored English name.
//
// In this file, in order: filters and helpers, the page (toolbar, table, create / seed / delete dialogs), the seed preview.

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

// ==================== FILTERS ====================

// The filters of the roles list with their "show everything" value; they live in the address bar
const ROLE_FILTER_DEFAULTS = {
  q: '',
  // '' / 'system' (Mặc định) / 'custom' (Tùy chỉnh)
  type: '',
  // Column title clicked last; '' = the server order (highest level first)
  sort: '',
  dir: 'asc'
};

const TYPE_OPTIONS = [
  { value: '', label: 'Tất cả' },
  { value: 'system', label: 'Mặc định' },
  { value: 'custom', label: 'Tùy chỉnh' }
];

// The first click on a number or date column shows the largest / newest first
const SORT_FIRST_DIR: Record<string, SortDir> = {
  name: 'asc',
  staffCount: 'desc',
  permissionCount: 'desc',
  createdAt: 'desc'
};

/** The Vietnamese name, the stored name and the description of a role, for the search */
function role_search_text(role: Role): string {
  return fold_search_text(`${roleDisplayName(role.name)} ${role.name} ${role.description || ''}`);
}

function sort_value(role: Role, column: string): string | number {
  if (column === 'name') return fold_search_text(roleDisplayName(role.name));
  if (column === 'staffCount') return role.staffCount || 0;
  if (column === 'permissionCount') return role.permissionCount || 0;
  return role.createdAt || '';
}

/** The roles that match the filters, in the order of the clicked column (the server order when none) */
function filter_roles(roles: Role[], filters: typeof ROLE_FILTER_DEFAULTS): Role[] {
  const words = fold_search_text(filters.q).split(/\s+/).filter(Boolean);
  const matching = roles.filter((role) => {
    if (filters.type === 'system' && !role.isSystem) return false;
    if (filters.type === 'custom' && role.isSystem) return false;
    if (words.length === 0) return true;
    const haystack = role_search_text(role);
    return words.every((word) => haystack.includes(word));
  });
  if (!filters.sort) return matching;
  const direction = filters.dir === 'desc' ? -1 : 1;
  return [...matching].sort((left, right) => {
    const left_value = sort_value(left, filters.sort);
    const right_value = sort_value(right, filters.sort);
    if (left_value < right_value) return -direction;
    if (left_value > right_value) return direction;
    return 0;
  });
}

// Why the delete button of a role is greyed out, or '' when it can be deleted
function delete_block_reason(role: Role, can_delete: boolean): string {
  if (!can_delete) return 'Chỉ siêu quản trị được xóa vai trò';
  if (role.isSystem) return 'Không xóa được vai trò mặc định';
  if ((role.staffCount || 0) > 0) return `Đang giao cho ${role.staffCount} nhân viên: gỡ vai trò khỏi họ trước khi xóa`;
  return '';
}

// ==================== PAGE ====================

export default function RolesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const hasPermission = useHasStaffPermission();
  const isSuperAdmin = useIsSuperAdmin();
  // The server lets only the Super Admin create, edit and delete roles, so the buttons say the same
  const canCreate = isSuperAdmin && hasPermission('roles', 'create');
  const canEdit = isSuperAdmin && hasPermission('roles', 'edit');
  const canDelete = isSuperAdmin && hasPermission('roles', 'delete');

  const list = useListFilters({ key: 'roles', defaults: ROLE_FILTER_DEFAULTS, remember: ['type', 'sort', 'dir'] });
  const { filters, setFilter, setFilters } = list;

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [roleToDelete, setRoleToDelete] = useState<Role | null>(null);

  // Form state for create
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    level: '0'
  });

  // Every role at once; the filters work on this list
  const {
    data: rolesData,
    isFetching: rolesLoading,
    refetch: refetchRoles
  } = useQuery({
    queryKey: ['roles', 'all'],
    queryFn: async () => request(`/api/admin/roles?pageSize=100`)
  });

  // Create role mutation
  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      return request('/api/admin/roles', {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },
    onSuccess: () => {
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

  const allRoles: Role[] = (rolesData as any)?.items || [];
  const roles = useMemo(() => filter_roles(allRoles, filters), [allRoles, filters]);
  // First load: no roles yet and the list is being fetched (counts show "Đang tải..." instead of 0)
  const rolesFirstLoad = rolesLoading && allRoles.length === 0;
  const isCreateDirty = formData.name.trim() !== '' || formData.description.trim() !== '' || formData.level !== '0';

  // Sorting is not a filter: "Bỏ lọc" keeps it
  const filterCount = [filters.q, filters.type].filter(Boolean).length;
  const clearFilters = () => setFilters({ q: '', type: '' });
  const sortBy = (column: string) => {
    const next = next_sort({ sort: filters.sort, dir: (filters.dir as SortDir) || 'asc' }, column, SORT_FIRST_DIR[column] || 'asc');
    setFilters({ sort: next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort, dir: (filters.dir as SortDir) || 'asc', onSort: sortBy };

  // PAGE BUTTONS: Làm mới, Vai trò đã xóa, Thêm vai trò, then the rarely used actions in "⋯"
  const renderPageActions = () => (
    <>
      <RefreshButton onClick={() => refetchRoles()} loading={rolesLoading} />
      {hasPermission('roles', 'view_deleted') && (
        <Button variant="outline" onClick={() => navigate('/deleted/roles')} className={`${ADMIN_BTN_OUTLINE} gap-2`}>
          <Trash2 className="h-4 w-4" />
          Vai trò đã xóa
        </Button>
      )}
      {canCreate && (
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
      {isSuperAdmin && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" aria-label="Thao tác khác" title="Thao tác khác" className={`${ADMIN_BTN_OUTLINE} w-10 px-0`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem disabled={seedMutation.isPending || isLoadingSeedPlan} onSelect={() => void handleSeed()}>
              <ShieldCheck className="mr-2 h-4 w-4" />
              {isLoadingSeedPlan ? 'Đang kiểm tra...' : 'Khởi tạo vai trò mặc định'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );

  // TOOLBAR
  const renderToolbar = () => (
    <AdminFilterBar summary={loading_count_text(rolesFirstLoad, roles.length, `${roles.length} vai trò`)} activeCount={filterCount} onClear={clearFilters}>
      <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên vai trò hoặc mô tả" />
      <FilterSegment label="Loại vai trò" value={filters.type} onChange={(value) => setFilter('type', value)} options={TYPE_OPTIONS} />
    </AdminFilterBar>
  );

  // TABLE
  const renderRowActions = (role: Role) => {
    const deleteReason = delete_block_reason(role, canDelete);
    return (
      <RowActions>
        <RowActionButton action="view" onClick={() => navigate(`/roles/${role.id}?mode=view`)} />
        <RowActionButton
          action="edit"
          disabled={!canEdit}
          label={canEdit ? undefined : 'Chỉ siêu quản trị được sửa vai trò'}
          onClick={() => navigate(`/roles/${role.id}?mode=edit`)}
        />
        <RowActionButton
          action="delete"
          disabled={Boolean(deleteReason)}
          label={deleteReason || `Xóa vai trò ${roleDisplayName(role.name)}`}
          onClick={() => setRoleToDelete(role)}
        />
      </RowActions>
    );
  };

  // A click on the row opens the role to read; editing is the pencil button
  const renderRoleRow = (role: Role) => (
    <TableRow key={role.id} className="cursor-pointer" onClick={() => navigate(`/roles/${role.id}?mode=view`)}>
      <TableCell className={`font-medium ${ADMIN_COL_TEXT}`}>
        <span className="block truncate" title={roleDisplayName(role.name)}>
          {roleDisplayName(role.name)}
        </span>
        {roleLevelLabel(role.level) !== roleDisplayName(role.name) && (
          <span className="block truncate text-xs font-normal text-slate-500">Cấp độ: {roleLevelLabel(role.level)}</span>
        )}
      </TableCell>
      <TableCell className={ADMIN_COL_CHIP}>
        {role.isSystem ? <StatusBadge tone="neutral">Mặc định</StatusBadge> : <StatusBadge tone="info">Tùy chỉnh</StatusBadge>}
      </TableCell>
      <TableCell className={ADMIN_COL_NUM}>{role.staffCount || 0}</TableCell>
      <TableCell className={ADMIN_COL_NUM}>
        {role.permissionCount || 0}/{TOTAL_APPLICABLE_PERMISSIONS}
      </TableCell>
      <TableCell className={`whitespace-normal text-slate-600 ${ADMIN_COL_TEXT}`}>
        <span className="line-clamp-2" title={role.description || ''}>
          {role.description || '-'}
        </span>
      </TableCell>
      <TableCell className={`text-xs leading-snug text-slate-600 ${ADMIN_COL_TEXT}`}>
        <span className="block">Tạo {formatVnDate(role.createdAt)}</span>
        <span className="block text-slate-400">Sửa {formatVnDate(role.updatedAt)}</span>
      </TableCell>
      <TableCell className={ADMIN_COL_ACTIONS} onClick={(e) => e.stopPropagation()}>
        {renderRowActions(role)}
      </TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (rolesLoading && allRoles.length === 0) return <TableSkeleton />;
    if (roles.length === 0) {
      return filterCount > 0 ? (
        <EmptyState title="Không có vai trò khớp bộ lọc" action={<ClearFiltersButton onClick={clearFilters} />} />
      ) : (
        <EmptyState title="Chưa có vai trò nào" />
      );
    }
    return (
      <Table className="min-w-[1000px] table-fixed">
        {/* Fixed widths per column (816 px in all); the description takes whatever is left, about 240 px on a
            1366 px screen. There is no level column: a default role is named after its level, so the level is
            shown under the name only when it differs. Created and updated dates share one column. */}
        <colgroup>
          <col className="w-[260px]" />
          <col className="w-[110px]" />
          <col className="w-[110px]" />
          <col className="w-[96px]" />
          <col />
          <col className="w-[130px]" />
          <col className="w-[120px]" />
        </colgroup>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="hover:bg-transparent">
            <SortableHead label="Tên vai trò" column="name" {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Loại</TableHead>
            <SortableHead label="Nhân viên" column="staffCount" align={ADMIN_COL_NUM} {...sortState} />
            <SortableHead label="Quyền" column="permissionCount" align={ADMIN_COL_NUM} {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Mô tả</TableHead>
            <SortableHead label="Thời gian" column="createdAt" {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_ACTIONS}`}>Thao tác</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{roles.map(renderRoleRow)}</TableBody>
      </Table>
    );
  };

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
      <div className="space-y-4">
        <PageHeader
          title="Quyền & vai trò"
          description={loading_count_text(rolesFirstLoad, allRoles.length, `Tổng cộng ${allRoles.length} vai trò trong hệ thống`)}
          actions={renderPageActions()}
        />

        {renderToolbar()}

        <div className={`${ADMIN_CARD} overflow-x-auto`}>{renderTable()}</div>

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

        {/* DELETE DIALOG: names the role as staff read it */}
        <ConfirmDeleteDialog
          isOpen={roleToDelete !== null}
          onOpenChange={(open) => {
            if (!open && !deleteMutation.isPending) setRoleToDelete(null);
          }}
          description={
            <>
              Bạn có chắc chắn muốn xóa vai trò "<strong>{roleDisplayName(roleToDelete?.name)}</strong>"? Bạn có thể khôi phục lại từ mục
              "Vai trò đã xóa".
            </>
          }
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
