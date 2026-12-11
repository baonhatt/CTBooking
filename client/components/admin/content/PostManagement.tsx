import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Plus, FileText, Eye, ListOrdered } from 'lucide-react';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { AdminFilterBar, FilterGroup, FilterSearch, FilterSelect } from '@/components/admin/common/AdminFilterBar';
import { BranchFilterSelect, useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_BTN_PRIMARY,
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
import { BranchIdsBadge } from '@/components/admin/BranchIdsBadge';
import { getPosts, updatePostApi, deletePostApi } from '@/lib/api';
import { formatVnDate, formatVnDateTime } from '@/lib/format';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { useStaffStore } from '@/store/staffStore';
import { branch_scope_of, staff_may_modify_scope } from '@/lib/branch-scope';

// The post list ("Bài viết & bảng tin"). Creating, editing and viewing a post happen on the pages PostCreate and
// PostEdit; they get the list's address (filters, page) in the router state, so their back button returns to the
// same filtered page.
//
// In this file, in order: filter defaults and choices, the component (loading, filters and sorting, row buttons,
// archive / restore / permanent delete), then the page: header, filter bar, table, pagination, the two confirmations.

interface PostData {
  id: number;
  title: string;
  slug?: string;
  content: string;
  excerpt?: string;
  featured_image?: string;
  status: string;
  is_featured?: boolean;
  view_count?: number;
  published_at?: string;
  created_at: string;
  updated_at: string;
  // all_branches = every branch; otherwise the branches in branch_ids
  all_branches?: boolean;
  branch_ids?: number[];
  created_by_staff_name?: string | null;
  updated_by_staff_name?: string | null;
}

// Shown on the row buttons of a post a branch staff member may not change
export const POST_LOCKED_TEXT =
  'Chỉ siêu quản trị sửa được bài viết này (bài dùng cho tất cả chi nhánh, chưa gắn chi nhánh, hoặc có chi nhánh bạn không phụ trách)';

// The router state PostEdit reads to go back to the same filtered list
export type PostListReturnState = { list_search?: string };

// ==== FILTERS ====
// The filters of the post list, with their "show everything" value. They live in the address bar.
const POST_FILTER_DEFAULTS = {
  q: '',
  // '' / 'draft' / 'published' / 'archived'
  status: '',
  // Branch id as text; '' = every branch (of mine, for branch staff: the server limits the rows)
  branch: '',
  // '' / 'yes' / 'no'
  featured: '',
  // Column title clicked last; '' = published first, then drafts, then archived, newest first
  sort: '',
  dir: 'desc'
};

const STATUS_OPTIONS = [
  { value: '', label: 'Mọi trạng thái' },
  { value: 'draft', label: 'Bản nháp' },
  { value: 'published', label: 'Đã xuất bản' },
  { value: 'archived', label: 'Đã lưu trữ' }
];

const FEATURED_OPTIONS = [
  { value: '', label: 'Mọi bài (nổi bật & thường)' },
  { value: 'yes', label: 'Chỉ bài nổi bật' },
  { value: 'no', label: 'Bài không nổi bật' }
];

// Every sortable column shows the newest / most viewed first on the first click
const SORT_FIRST_DIR: Record<string, SortDir> = { updated_at: 'desc', published_at: 'desc', view_count: 'desc' };

export const PostManagement = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const isSuperAdmin = useIsSuperAdmin();
  const permissions = useStaffPermissions();

  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };
  // A branch staff member changes only posts that belong to their branches alone; the server refuses the rest
  const staffBranchIds = useStaffStore((state) => state.branchIds);
  const canModifyPost = (post: PostData) => isSuperAdmin || staff_may_modify_scope(branch_scope_of(post), staffBranchIds);

  const list = useListFilters({ key: 'posts', defaults: POST_FILTER_DEFAULTS, remember: ['status', 'branch', 'featured', 'sort', 'dir'] });
  const { filters, setFilter, setFilters, page, pageSize } = list;
  const branchOptions = useBranchOptions();

  const [posts, setPosts] = useState<PostData[]>([]);
  const [totalPosts, setTotalPosts] = useState(0);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  // The post waiting for "Lưu trữ" / "Xóa vĩnh viễn" to be confirmed (two separate confirmations)
  const [postToArchive, setPostToArchive] = useState<PostData | null>(null);
  const [postToDelete, setPostToDelete] = useState<PostData | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const fetchPosts = useCallback(async () => {
    setIsLoading(true);
    try {
      const { items, total } = await getPosts({
        page,
        pageSize,
        q: filters.q,
        status: filters.status || undefined,
        branch_id: filters.branch ? Number(filters.branch) : null,
        featured: filters.featured || undefined,
        sort: filters.sort || undefined,
        dir: filters.sort ? (filters.dir === 'asc' ? 'asc' : 'desc') : undefined
      });
      setPosts(items);
      setTotalPosts(Number(total || 0));
    } catch (error: any) {
      notify.error(error, 'Không tải được danh sách bài viết');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  // A remembered branch the staff member no longer has would show an empty list with a select that looks unset
  useEffect(() => {
    if (branchOptions.loading || branchOptions.failed || !filters.branch) return;
    if (!branchOptions.branches.some((branch) => String(branch.id) === filters.branch)) setFilter('branch', '');
  }, [branchOptions.loading, branchOptions.failed, branchOptions.branches, filters.branch, setFilter]);

  // Sorting is not a filter: "Bỏ lọc" keeps it
  const filterCount = [filters.q, filters.status, filters.branch, filters.featured].filter(Boolean).length;
  const isFiltered = filterCount > 0;
  const clear_filters = () => setFilters({ q: '', status: '', branch: '', featured: '' });

  const sort_by = (column: string) => {
    const next = next_sort({ sort: filters.sort, dir: (filters.dir as SortDir) || 'desc' }, column, SORT_FIRST_DIR[column] || 'desc');
    setFilters({ sort: next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort, dir: (filters.dir as SortDir) || 'desc', onSort: sort_by };

  const totalPages = useMemo(() => Math.max(1, Math.ceil(totalPosts / pageSize)), [totalPosts, pageSize]);

  // The edit page goes back to this address (filters and page) with its back button
  const returnState: PostListReturnState = { list_search: location.search };

  const handleCreate = () => {
    navigate('/posts/new');
  };

  const handleEdit = (post: PostData) => {
    navigate(`/posts/${post.id}/edit?mode=edit`, { state: returnState });
  };

  const handleView = (post: PostData) => {
    navigate(`/posts/${post.id}/edit?mode=view`, { state: returnState });
  };

  // Take a post out of the archive: it goes back to draft
  const handleRestore = async (post: PostData) => {
    if (!post.id) return;
    try {
      await updatePostApi(post.id, { status: 'draft' });
      notify.success('Đã khôi phục bài viết về bản nháp');
      fetchPosts();
    } catch (error: any) {
      notify.error(error, 'Không khôi phục được bài viết');
    }
  };

  const confirmArchive = async () => {
    if (!postToArchive?.id) return;
    setIsBusy(true);
    try {
      await deletePostApi(postToArchive.id, false);
      notify.success('Đã lưu trữ bài viết');
      setPostToArchive(null);
      fetchPosts();
    } catch (error: any) {
      notify.error(error, 'Không lưu trữ được bài viết');
    } finally {
      setIsBusy(false);
    }
  };

  const confirmHardDelete = async () => {
    if (!postToDelete?.id) return;
    setIsBusy(true);
    try {
      await deletePostApi(postToDelete.id, true);
      notify.success('Đã xóa vĩnh viễn bài viết');
      setPostToDelete(null);
      fetchPosts();
    } catch (error: any) {
      notify.error(error, 'Không xóa được bài viết');
    } finally {
      setIsBusy(false);
    }
  };

  // Post status -> shared badge (archived posts show "Đã lưu trữ", the same words as the status filter)
  const render_status = (status: string) =>
    status === 'published' || status === 'draft' ? <StatusBadge status={status} /> : <StatusBadge tone="neutral">Đã lưu trữ</StatusBadge>;

  // ROW BUTTONS: always shown; locked with the reason when the staff member may not use them.
  // Archived posts get "Khôi phục" instead of "Lưu trữ". "Xóa vĩnh viễn" is a button of its own with its own question.
  const renderRowActions = (post: PostData) => {
    const mayModify = canModifyPost(post);
    const canEdit = hasPermission('posts', 'edit');
    const canArchive = hasPermission('posts', 'delete');
    const isPublished = post.status === 'published';
    const editLabel = !canEdit ? 'Bạn không có quyền sửa bài viết' : mayModify ? 'Chỉnh sửa' : POST_LOCKED_TEXT;
    const archiveLabel = !canArchive
      ? 'Bạn không có quyền lưu trữ bài viết'
      : !mayModify
        ? POST_LOCKED_TEXT
        : isPublished
          ? 'Bài đang xuất bản: gỡ xuất bản trước khi lưu trữ'
          : 'Lưu trữ bài viết';
    const deleteLabel = !isSuperAdmin
      ? 'Chỉ siêu quản trị xóa vĩnh viễn được'
      : isPublished
        ? 'Bài đang xuất bản: gỡ xuất bản trước khi xóa'
        : 'Xóa vĩnh viễn';
    return (
      <RowActions>
        <RowActionButton action="view" label="Xem chi tiết" onClick={() => handleView(post)} />
        <RowActionButton action="edit" label={editLabel} disabled={!canEdit || !mayModify} onClick={() => canEdit && mayModify && handleEdit(post)} />
        {post.status === 'archived' ? (
          <RowActionButton
            action="restore"
            label={!canEdit ? 'Bạn không có quyền khôi phục bài viết' : mayModify ? 'Khôi phục về bản nháp' : POST_LOCKED_TEXT}
            disabled={!canEdit || !mayModify}
            onClick={() => canEdit && mayModify && handleRestore(post)}
          />
        ) : (
          <RowActionButton
            action="archive"
            label={archiveLabel}
            disabled={!canArchive || !mayModify || isPublished}
            onClick={() => canArchive && mayModify && !isPublished && setPostToArchive(post)}
          />
        )}
        <RowActionButton
          action="delete"
          label={deleteLabel}
          disabled={!isSuperAdmin || isPublished}
          onClick={() => isSuperAdmin && !isPublished && setPostToDelete(post)}
        />
      </RowActions>
    );
  };

  const renderPostRow = (post: PostData) => (
    <TableRow key={post.id} className="transition-colors hover:bg-slate-50/50">
      <TableCell className={`whitespace-normal px-3 py-2.5 ${ADMIN_COL_TEXT}`}>
        <div className="flex min-w-[220px] max-w-[320px] items-center gap-2.5 2xl:max-w-[440px]">
          {post.featured_image && (
            <img
              src={post.featured_image}
              alt={`Ảnh đại diện: ${post.title}`}
              loading="lazy"
              className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover shadow-sm"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 whitespace-normal break-words text-sm font-semibold leading-snug text-slate-800" title={post.title}>
              {post.title}
            </div>
            {post.slug && (
              <div className="max-w-[260px] truncate text-[11px] text-slate-400 2xl:max-w-[380px]" title={`/bai-viet/${post.slug}`}>
                /{post.slug}
              </div>
            )}
            <div className="mt-0.5 flex items-center gap-2">
              {post.is_featured && <StatusBadge tone="info">Nổi bật</StatusBadge>}
              {post.excerpt && (
                <div className="hidden max-w-[220px] truncate text-[11px] text-slate-400 sm:block 2xl:max-w-[340px]" title={post.excerpt}>
                  {post.excerpt}
                </div>
              )}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className={`px-2 text-xs text-slate-500 ${ADMIN_COL_TEXT}`}>
        <span className="block">{formatVnDateTime(post.updated_at)}</span>
        {post.updated_by_staff_name && (
          <span className="block max-w-[130px] truncate text-[11px] text-slate-400" title={post.updated_by_staff_name}>
            bởi {post.updated_by_staff_name}
          </span>
        )}
      </TableCell>
      <TableCell className={`px-2 ${ADMIN_COL_TEXT}`}>
        <BranchIdsBadge all_branches={post.all_branches} branch_ids={post.branch_ids} branches={branchOptions.branches} className="text-[11px]" />
      </TableCell>
      <TableCell className={`px-2 ${ADMIN_COL_CHIP}`}>{render_status(post.status)}</TableCell>
      <TableCell className={`px-2 text-xs text-slate-500 ${ADMIN_COL_TEXT}`}>{formatVnDate(post.published_at)}</TableCell>
      <TableCell className={`px-2 ${ADMIN_COL_NUM}`}>
        <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 text-xs tabular-nums text-slate-600">
          <Eye className="h-3 w-3" />
          {post.view_count || 0}
        </span>
      </TableCell>
      <TableCell className={`pl-1 pr-3 ${ADMIN_COL_ACTIONS}`}>{renderRowActions(post)}</TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (isLoading) return <TableSkeleton rows={6} />;
    if (posts.length === 0) {
      return (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title={isFiltered ? 'Không có bài viết khớp bộ lọc' : 'Chưa có bài viết nào'}
          action={isFiltered ? <ClearFiltersButton onClick={clear_filters} /> : undefined}
        />
      );
    }
    return (
      <Table className="w-full">
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="hover:bg-transparent">
            <TableHead className={`${ADMIN_TH} px-3 ${ADMIN_COL_TEXT}`}>Tiêu đề</TableHead>
            {/* "Cập nhật": when and by whom, at every width (the old "Tác giả" column was empty: the creator is not
                recorded on older posts) */}
            <SortableHead label="Cập nhật" column="updated_at" className="w-[140px] px-2" {...sortState} />
            <TableHead className={`${ADMIN_TH} w-[130px] px-2 ${ADMIN_COL_TEXT}`}>Chi nhánh</TableHead>
            <TableHead className={`${ADMIN_TH} w-[110px] px-2 ${ADMIN_COL_CHIP}`}>Trạng thái</TableHead>
            <SortableHead label="Xuất bản" column="published_at" className="w-[100px] px-2" {...sortState} />
            <SortableHead label="Lượt xem" column="view_count" align={ADMIN_COL_NUM} className="w-[90px] px-2" {...sortState} />
            <TableHead className={`${ADMIN_TH} w-[160px] pl-1 pr-3 ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{posts.map(renderPostRow)}</TableBody>
      </Table>
    );
  };

  // "N kết quả" while filtering; after a column title was clicked, a way back to the default order
  const renderSummary = () => {
    if (!isFiltered && !filters.sort) return undefined;
    return (
      <span className="inline-flex items-center gap-2">
        {isFiltered && <span>{loading_count_text(isLoading, totalPosts, `${totalPosts} kết quả`)}</span>}
        {filters.sort && (
          <button
            type="button"
            onClick={() => setFilters({ sort: '', dir: 'desc' })}
            title="Bỏ sắp xếp theo cột: bài đã xuất bản trước, rồi bản nháp, rồi lưu trữ, mới nhất trước"
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50"
          >
            <ListOrdered className="h-4 w-4" />
            Thứ tự mặc định
          </button>
        )}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bài viết & bảng tin"
        description={loading_count_text(
          isLoading,
          totalPosts,
          isFiltered ? `${totalPosts} bài viết khớp bộ lọc` : `Tổng cộng ${totalPosts} bài viết`
        )}
        actions={
          <>
            <RefreshButton onClick={fetchPosts} loading={isLoading} />
            {hasPermission('posts', 'create') && (
              <Button onClick={handleCreate} className={`${ADMIN_BTN_PRIMARY} gap-2`}>
                <Plus className="h-4 w-4" /> Thêm bài viết
              </Button>
            )}
          </>
        }
      />

      {/* TOOLBAR: search | status, branch, featured */}
      <AdminFilterBar summary={renderSummary()} activeCount={filterCount} onClear={clear_filters}>
        <FilterGroup>
          <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tiêu đề bài viết" />
        </FilterGroup>
        <FilterGroup>
          <FilterSelect label="Trạng thái" value={filters.status} onChange={(value) => setFilter('status', value)} options={STATUS_OPTIONS} widthClass="w-40" />
          <BranchFilterSelect
            value={filters.branch}
            onChange={(value) => setFilter('branch', value)}
            branches={branchOptions.branches}
            loading={branchOptions.loading}
            failed={branchOptions.failed}
          />
          <FilterSelect
            label="Nổi bật"
            value={filters.featured}
            onChange={(value) => setFilter('featured', value)}
            options={FEATURED_OPTIONS}
            widthClass="w-44"
          />
        </FilterGroup>
      </AdminFilterBar>

      {/* TABLE */}
      <Card className={`${ADMIN_CARD} w-full min-w-0 overflow-hidden`}>
        <CardContent className="p-0">{renderTable()}</CardContent>
      </Card>

      {/* PAGINATION */}
      <AdminPagination
        page={page}
        totalPages={totalPages}
        onPageChange={list.setPage}
        totalLabel={loading_count_text(isLoading, totalPosts, `${totalPosts} bài viết`)}
        pageSize={pageSize}
        onPageSizeChange={list.setPageSize}
      />

      {/* ARCHIVE CONFIRMATION */}
      <ConfirmDialog
        open={Boolean(postToArchive)}
        onOpenChange={(open) => !open && !isBusy && setPostToArchive(null)}
        variant="warning"
        title="Lưu trữ bài viết"
        description={`Lưu trữ bài viết "${postToArchive?.title ?? ''}"? Bài viết vẫn còn trong hệ thống (trạng thái Đã lưu trữ) và khôi phục được.`}
        confirmText="Lưu trữ"
        busy={isBusy}
        onConfirm={confirmArchive}
      />

      {/* PERMANENT DELETE CONFIRMATION (Super Admin only) */}
      <ConfirmDialog
        open={Boolean(postToDelete)}
        onOpenChange={(open) => !open && !isBusy && setPostToDelete(null)}
        variant="danger"
        title="Xóa vĩnh viễn bài viết"
        description={
          <span>
            Xóa hẳn bài viết <strong>"{postToDelete?.title}"</strong> khỏi hệ thống, kèm ảnh đại diện?
            <br />
            Không khôi phục được. Muốn giữ lại để dùng sau, hãy bấm "Lưu trữ" thay vì xóa.
          </span>
        }
        confirmText="Xóa vĩnh viễn"
        busy={isBusy}
        onConfirm={confirmHardDelete}
      />
    </div>
  );
};
