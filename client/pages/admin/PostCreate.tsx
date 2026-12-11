import React, { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { createPostApi } from '@/lib/api';
import { useIsSuperAdmin, useStaffBranchIds } from '@/hooks/useStaffPermission';
import { default_branch_scope } from '@/lib/branch-scope';
import {
  POST_ERROR_ORDER,
  build_post_payload,
  snapshot_post_data,
  validate_post,
  type PostFormData,
  type PostFormErrors,
  type PostStatus
} from '@/lib/post-form';

// New post. The fields are the shared PostForm; this page starts it empty, saves it and then opens the edit page.
export default function PostCreatePage() {
  const navigate = useNavigate();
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
  const [isSaving, setIsSaving] = useState(false);
  const isSuperAdmin = useIsSuperAdmin();
  const staffBranchIds = useStaffBranchIds();
  const [editData, setEditData] = useState<PostFormData>(() => ({
    // A Super Admin starts with every branch; a staff member limited to some branches with their own
    ...default_branch_scope(isSuperAdmin, staffBranchIds),
    title: '',
    content: '',
    excerpt: '',
    status: 'draft',
    is_featured: false,
    meta_description: '',
    meta_keywords: '',
    seo_title: '',
    canonical_url: '',
    schema_type: 'Article'
  }));
  const [errors, setErrors] = useState<PostFormErrors>({});
  const initialSnapshotRef = useRef<string>('');
  // Sticky page header: the editor toolbar and the right column stick right under it
  const stickyHeaderRef = useRef<HTMLDivElement>(null);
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

  // Back / Hủy: leave at once, or ask first when there are unsaved changes
  const askLeave = () => {
    if (isSaving) return;
    if (hasUnsavedChanges()) {
      setIsLeaveConfirmOpen(true);
    } else {
      navigate('/posts');
    }
  };

  // Snapshot of the empty form, to tell later whether anything was typed
  useEffect(() => {
    initialSnapshotRef.current = snapshot_post_data(editData);
  }, []);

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

  const handleSave = async (status: PostStatus) => {
    if (isSaving) return;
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
      const images = await upload_post_images(editData);
      if (!images) return;
      const result = await createPostApi(build_post_payload(editData, status, images));
      notify.created('bài viết');
      // Nothing left unsaved: the edit page opens without the leave warning
      initialSnapshotRef.current = snapshot_post_data(editData);
      navigate(result.post?.id ? `/posts/${result.post.id}/edit` : '/posts');
    } catch (error: any) {
      notify.error(error, 'Không lưu được bài viết');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AdminLayout active={active} setActive={setActive} adminEmailState={adminEmail} handleLogout={handleLogout}>
      <div className="min-h-screen bg-slate-50">
        <PostPageHeader
          headerRef={stickyHeaderRef}
          title={editData.title?.trim() || 'Bài viết mới'}
          status={<StatusBadge status="draft">Bản nháp</StatusBadge>}
          isDirty={hasUnsavedChanges()}
          onBack={askLeave}
          actions={
            <>
              <Button variant="outline" onClick={askLeave} disabled={isSaving} className={ADMIN_BTN_OUTLINE}>
                {ADMIN_TEXT.cancel}
              </Button>
              <Button variant="outline" onClick={() => handleSave('draft')} disabled={isSaving} className={ADMIN_BTN_OUTLINE}>
                Lưu nháp
              </Button>
              <Button onClick={() => handleSave('published')} disabled={isSaving} className={ADMIN_BTN_PRIMARY}>
                {isSaving ? ADMIN_TEXT.busy : 'Xuất bản'}
              </Button>
            </>
          }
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
          slugFollowsTitle
        />
      </div>

      <PostLeaveConfirm
        open={isLeaveConfirmOpen}
        onOpenChange={setIsLeaveConfirmOpen}
        onConfirm={() => {
          setIsLeaveConfirmOpen(false);
          navigate('/posts');
        }}
      />
    </AdminLayout>
  );
}
