import React, { useEffect, useState, useRef } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { notify } from '@/components/admin/common/notify';
import { focus_first_field_error } from '@/components/admin/common/focusFieldError';
import { ADMIN_BTN_OUTLINE, ADMIN_BTN_PRIMARY, ADMIN_TEXT } from '@/components/admin/common/adminTokens';
import {
  PostForm,
  PostLeaveConfirm,
  PostPageHeader,
  upload_post_images,
  usePostBranchOptions
} from '@/components/admin/content/PostForm';
import { updatePostApi, getPostById } from '@/lib/api';
import { branch_scope_of, staff_may_modify_scope, type BranchScope } from '@/lib/branch-scope';
import {
  POST_ERROR_ORDER,
  build_post_payload,
  changed_post_fields,
  snapshot_post_data,
  validate_post,
  type PostFormData,
  type PostFormErrors,
  type PostStatus
} from '@/lib/post-form';
import { useStaffStore } from '@/store/staffStore';
import { POST_LOCKED_TEXT, type PostListReturnState } from '@/components/admin/content/PostManagement';

// Facts about the saved post (shown in the header; they are not part of the editable form)
type PostFacts = {
  view_count?: number;
  created_at?: string;
  updated_at?: string;
  created_by_staff_name?: string | null;
  updated_by_staff_name?: string | null;
};

// View or edit one post (?mode=view / ?mode=edit). The fields are the shared PostForm; this page loads, saves and
// switches between viewing and editing.
export default function PostEditPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isSuperAdmin = useIsSuperAdmin();
  const permissions = useStaffPermissions();

  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };

  const canEdit = hasPermission('posts', 'edit');
  const initialMode = searchParams.get('mode') || 'edit';
  // The mode asked for; the mode shown (isEditMode, below) is also read-only when the post is locked for this staff member
  const [editModeChosen, setIsEditMode] = useState(canEdit ? initialMode === 'edit' : false);
  const [active, setActive] = useState<
    | 'dashboard'
    | 'users'
    | 'movies'
    | 'toys'
    | 'posts'
    | 'transactions'
    | 'tickets'
    | 'ticket-check'
    | 'uploads'
    | 'email-logs'
    | 'settings'
    | 'branches'
    | 'staff'
    | 'roles'
    | 'audit-logs'
  >('posts');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [editData, setEditData] = useState<PostFormData>({});
  const [errors, setErrors] = useState<PostFormErrors>({});
  // The branches of the post as saved: a branch staff member may change it only when every one of them is theirs
  const [savedScope, setSavedScope] = useState<BranchScope | null>(null);
  const staffBranchIds = useStaffStore((state) => state.branchIds);
  const isLockedForStaff = !isSuperAdmin && savedScope !== null && !staff_may_modify_scope(savedScope, staffBranchIds);
  // Derived in the same render as the loaded post, so a locked post never shows editable inputs for a frame
  const isEditMode = editModeChosen && !isLockedForStaff;
  // The post as loaded or last saved: its snapshot tells what changed, and Hủy puts it back
  const initialSnapshotRef = useRef<string>('');
  const savedPostRef = useRef<PostFormData>({});
  // Sticky page header: the editor toolbar and the right column stick right under it
  const stickyHeaderRef = useRef<HTMLDivElement>(null);
  const [postFacts, setPostFacts] = useState<PostFacts | null>(null);
  const { branchOptions, branchOptionsLoading } = usePostBranchOptions();
  const [isLeaveConfirmOpen, setIsLeaveConfirmOpen] = useState(false);

  const adminEmail = localStorage.getItem('adminEmail') || '';

  const handleLogout = () => {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminEmail');
    window.dispatchEvent(new Event('admin-auth-changed'));
    window.location.href = '/';
  };

  const hasUnsavedChanges = () => initialSnapshotRef.current !== '' && initialSnapshotRef.current !== snapshot_post_data(editData);
  const changedFields = isEditMode ? changed_post_fields(initialSnapshotRef.current, editData) : {};

  // Back to the post list as it was left (filters and page come in the router state from the list)
  const backToList = () => {
    const listSearch = (location.state as PostListReturnState | null)?.list_search;
    navigate(typeof listSearch === 'string' && listSearch.startsWith('?') ? `/posts${listSearch}` : '/posts');
  };

  // Back: leave at once, or ask first when there are unsaved changes
  const askLeave = () => {
    if (isSaving) return;
    if (hasUnsavedChanges()) {
      setIsLeaveConfirmOpen(true);
    } else {
      backToList();
    }
  };

  // A background reload (after a save) keeps the form on screen; only a full load shows the loading state
  const fetchPost = async (options?: { background?: boolean }) => {
    if (!id) return;
    if (!options?.background) setIsLoading(true);
    try {
      const { post } = await getPostById(id);
      if (post) {
        // A background reload (after a save) replaces the form only while it still shows what was saved: text typed
        // in the meantime stays and shows as unsaved
        const savedSnapshot = initialSnapshotRef.current;
        if (options?.background) {
          setEditData((current) => (snapshot_post_data(current) === savedSnapshot ? post : current));
        } else {
          setEditData(post);
        }
        savedPostRef.current = post;
        setSavedScope(branch_scope_of(post));
        setPostFacts({
          view_count: post.view_count,
          created_at: post.created_at,
          updated_at: post.updated_at,
          created_by_staff_name: post.created_by_staff_name,
          updated_by_staff_name: post.updated_by_staff_name
        });
        initialSnapshotRef.current = snapshot_post_data(post);
      } else {
        notify.error('Không tìm thấy bài viết');
        navigate('/posts');
      }
    } catch (error: any) {
      notify.error(error, 'Không tải được bài viết');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPost();
  }, [id]);

  // A post opened with ?mode=edit that the staff member may not change is shown read-only
  // (isEditMode is already read-only for it; this keeps the chosen mode and the URL in step)
  useEffect(() => {
    if (isLockedForStaff && editModeChosen) {
      setIsEditMode(false);
      setSearchParams({ mode: 'view' });
    }
  }, [isLockedForStaff]);

  // Unsaved changes warning when the tab is closed or reloaded
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [editData]);

  // overrideStatus: the button's status (Xuất bản, Gỡ xuất bản, Lưu nháp); none keeps the post's status
  const handleSave = async (overrideStatus?: PostStatus) => {
    if (!isEditMode || isLockedForStaff || isSaving) return;
    // Errors show under the fields; the first one comes into view with the cursor in it
    const found = validate_post(editData, isSuperAdmin);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      focus_first_field_error(found, POST_ERROR_ORDER);
      notify.error('Vui lòng kiểm tra các ô báo lỗi');
      return;
    }
    // A save that passes clears what is left from earlier (e.g. an image file that was refused and not kept)
    setErrors({});

    setIsSaving(true);
    try {
      // What the form held when Lưu was clicked: text typed while the images upload is kept, not overwritten
      const clickedSnapshot = snapshot_post_data(editData);
      const images = await upload_post_images(editData);
      if (!images) return;
      const nextStatus = overrideStatus || (editData.status as PostStatus) || 'draft';
      await updatePostApi(parseInt(id!), build_post_payload(editData, nextStatus, images));
      notify.saved('bài viết');
      const saved = { ...editData, ...images, status: nextStatus, imageFile: undefined, ogImageFile: undefined };
      setEditData((current) =>
        snapshot_post_data(current) === clickedSnapshot
          ? saved
          : { ...current, ...images, status: nextStatus, imageFile: undefined, ogImageFile: undefined }
      );
      savedPostRef.current = saved;
      initialSnapshotRef.current = snapshot_post_data(saved);
      fetchPost({ background: true });
    } catch (error: any) {
      notify.error(error, 'Không lưu được bài viết');
    } finally {
      setIsSaving(false);
    }
  };

  // Hủy while editing: back to the post as saved, read-only
  const cancelEdit = () => {
    setIsEditMode(false);
    setSearchParams({ mode: 'view' });
    setEditData(savedPostRef.current);
    setErrors({});
  };

  const startEdit = () => {
    if (isLockedForStaff) return;
    setIsEditMode(true);
    setSearchParams({ mode: 'edit' });
  };

  const currentStatus = editData.status || 'draft';
  const statusBadge =
    currentStatus === 'published' || currentStatus === 'draft' ? (
      <StatusBadge status={currentStatus} />
    ) : (
      <StatusBadge tone="neutral">Lưu trữ</StatusBadge>
    );

  const saveLabel = isSaving ? ADMIN_TEXT.busy : ADMIN_TEXT.save;
  const busyOr = (label: string) => (isSaving ? ADMIN_TEXT.busy : label);

  // Header buttons while editing, by the post's status; the blue one is the usual next step
  const editActions = (
    <>
      <Button variant="outline" onClick={cancelEdit} disabled={isSaving} className={ADMIN_BTN_OUTLINE}>
        {ADMIN_TEXT.cancel}
      </Button>
      {currentStatus === 'published' && (
        <>
          <Button variant="outline" onClick={() => handleSave('archived')} disabled={isSaving} className={ADMIN_BTN_OUTLINE}>
            Gỡ xuất bản
          </Button>
          <Button onClick={() => handleSave()} disabled={isSaving} className={ADMIN_BTN_PRIMARY}>
            {saveLabel}
          </Button>
        </>
      )}
      {currentStatus === 'draft' && (
        <>
          <Button variant="outline" onClick={() => handleSave('draft')} disabled={isSaving} className={ADMIN_BTN_OUTLINE}>
            Lưu nháp
          </Button>
          <Button onClick={() => handleSave('published')} disabled={isSaving} className={ADMIN_BTN_PRIMARY}>
            {busyOr('Xuất bản')}
          </Button>
        </>
      )}
      {currentStatus === 'archived' && (
        <>
          <Button variant="outline" onClick={() => handleSave()} disabled={isSaving} className={ADMIN_BTN_OUTLINE}>
            {ADMIN_TEXT.save}
          </Button>
          <Button variant="outline" onClick={() => handleSave('draft')} disabled={isSaving} className={ADMIN_BTN_OUTLINE}>
            Chuyển về nháp
          </Button>
          <Button onClick={() => handleSave('published')} disabled={isSaving} className={ADMIN_BTN_PRIMARY}>
            {busyOr('Xuất bản')}
          </Button>
        </>
      )}
    </>
  );

  const viewActions = canEdit && (
    <Button disabled={isLockedForStaff} title={isLockedForStaff ? POST_LOCKED_TEXT : undefined} onClick={startEdit} className={ADMIN_BTN_PRIMARY}>
      {ADMIN_TEXT.edit}
    </Button>
  );

  if (isLoading) {
    return (
      <AdminLayout active={active} setActive={setActive} adminEmailState={adminEmail} handleLogout={handleLogout}>
        <div className="flex h-96 items-center justify-center">
          <div className="text-slate-500">{ADMIN_TEXT.loading}</div>
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout active={active} setActive={setActive} adminEmailState={adminEmail} handleLogout={handleLogout}>
      <div className="min-h-screen bg-slate-50">
        <PostPageHeader
          headerRef={stickyHeaderRef}
          title={editData.title?.trim() || 'Bài viết chưa có tiêu đề'}
          status={statusBadge}
          isDirty={isEditMode && hasUnsavedChanges()}
          facts={postFacts}
          onBack={askLeave}
          actions={isEditMode ? editActions : viewActions}
        />

        <PostForm
          data={editData}
          setData={setEditData}
          errors={errors}
          setErrors={setErrors}
          isSuperAdmin={isSuperAdmin}
          branchOptions={branchOptions}
          branchOptionsLoading={branchOptionsLoading}
          stickyHeaderRef={stickyHeaderRef}
          disabled={!isEditMode}
          isChanged={(field) => Boolean(changedFields[field])}
          isPublished={currentStatus === 'published'}
        />
      </div>

      <PostLeaveConfirm
        open={isLeaveConfirmOpen}
        onOpenChange={setIsLeaveConfirmOpen}
        onConfirm={() => {
          setIsLeaveConfirmOpen(false);
          backToList();
        }}
      />
    </AdminLayout>
  );
}
