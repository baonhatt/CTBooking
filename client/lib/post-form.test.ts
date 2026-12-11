import { describe, it, expect } from 'vitest';
import { image_file_error } from '@/components/admin/common/imageFileRules';
import { build_post_payload, changed_post_fields, is_post_content_empty, snapshot_post_data, make_post_slug, post_share_preview, validate_post } from './post-form';

describe('make_post_slug', () => {
  it('drops accents and joins the words with "-"', () => {
    expect(make_post_slug('Lễ hội phim Đông 2026!')).toBe('le-hoi-phim-dong-2026');
  });

  it('trims dashes at both ends and collapses repeats', () => {
    expect(make_post_slug('  --Robot AI -- đi làm-- ')).toBe('robot-ai-di-lam');
  });
});

describe('is_post_content_empty', () => {
  it('an editor cleared by the user still counts as empty', () => {
    expect(is_post_content_empty('<p>&nbsp;</p>')).toBe(true);
    expect(is_post_content_empty('')).toBe(true);
  });

  it('text or a picture alone is content', () => {
    expect(is_post_content_empty('<p>Xin chào</p>')).toBe(false);
    expect(is_post_content_empty('<figure class="image"><img src="a.jpg"></figure>')).toBe(false);
  });
});

describe('validate_post', () => {
  const filled = { title: 'Tin mới', content: '<p>Nội dung</p>', all_branches: false, branch_ids: [2] };

  it('a filled post has no error', () => {
    expect(validate_post(filled, false)).toEqual({});
  });

  it('names every missing required field', () => {
    const errors = validate_post({ title: ' ', content: '<p></p>', all_branches: false, branch_ids: [] }, false);
    expect(Object.keys(errors).sort()).toEqual(['branches', 'content', 'title']);
  });

  it('a Super Admin may save a post without a branch, a branch staff member may not use "all branches"', () => {
    expect(validate_post({ ...filled, branch_ids: [] }, true)).toEqual({});
    expect(validate_post({ ...filled, all_branches: true, branch_ids: [] }, false).branches).toBeTruthy();
  });

  it('refuses a cover image that is not JPG, PNG or WEBP', () => {
    const gif = new File(['x'], 'a.gif', { type: 'image/gif' });
    expect(validate_post({ ...filled, imageFile: gif }, false).featured_image).toBe('Chỉ nhận ảnh JPG, PNG hoặc WEBP');
  });
});

describe('post image size', () => {
  it('a post image over 10MB is refused (posters and covers keep 15MB, they are compressed first)', () => {
    const file_of = (bytes: number) => ({ type: 'image/jpeg', size: bytes }) as File;
    const big = { title: 'Tin', content: '<p>Nội dung</p>', imageFile: file_of(12_000_000) };
    expect(validate_post(big as any, true).featured_image).toBe('Ảnh phải nhỏ hơn 10MB');
    expect(validate_post({ ...big, imageFile: file_of(9_000_000) } as any, true).featured_image).toBeUndefined();
    expect(image_file_error(file_of(12_000_000))).toBe('');
  });
});

describe('post_share_preview', () => {
  it('empty SEO fields take the title, the summary and the cover image, like the customer site', () => {
    expect(post_share_preview({ title: 'Tin', excerpt: 'Tóm tắt', featured_image: 'a.jpg' })).toEqual({
      title: 'Tin',
      description: 'Tóm tắt',
      image: 'a.jpg'
    });
  });

  it('filled SEO fields win', () => {
    const preview = post_share_preview({ title: 'Tin', seo_title: 'SEO', meta_description: 'Mô tả', og_image: 'b.jpg', featured_image: 'a.jpg' });
    expect(preview).toEqual({ title: 'SEO', description: 'Mô tả', image: 'b.jpg' });
  });

  it('without a summary the description is the default sentence of the site', () => {
    expect(post_share_preview({ title: 'Tin' }).description).toBe('Đọc bài viết "Tin" tại Cinesphere - Rạp chiếu phim công nghệ hiện đại.');
  });
});

describe('build_post_payload', () => {
  it('sends a cleared date as null and the branches as the API takes them', () => {
    const payload = build_post_payload({ title: ' Tin ', content: '<p>x</p>', all_branches: true }, 'draft', {});
    expect(payload.published_at).toBeNull();
    expect(payload.all_branches).toBe(true);
    expect(payload.title).toBe('Tin');
  });
});

describe('changed_post_fields', () => {
  it('a field the API sent as null and the form holds as empty is not a change', () => {
    const loaded = snapshot_post_data({ id: 1, title: 'Tin', excerpt: null as unknown as string, branch_ids: [2, 1] });
    expect(changed_post_fields(loaded, { id: 1, title: 'Tin', excerpt: '', branch_ids: [2, 1] })).toEqual({});
  });

  it('names the changed fields, a new image file included', () => {
    const loaded = snapshot_post_data({ id: 1, title: 'Tin' });
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    const changed = changed_post_fields(loaded, { id: 1, title: 'Tin mới', imageFile: file, featured_image: 'blob:x' });
    expect(changed.title).toBe(true);
    expect(changed.featured_image).toBe(true);
    expect(changed.content).toBeUndefined();
  });
});
