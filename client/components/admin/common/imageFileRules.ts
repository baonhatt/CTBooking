/*
 * Which image files a poster or a cover may be: the same rule for the movie poster and the VR package cover.
 * The file is only checked here; it is compressed / uploaded when the form is saved.
 */

// Biggest image accepted
export const IMAGE_MAX_BYTES = 15_000_000;
// Image types accepted (also the accept= of the file input)
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';
// What the hint under the drop zone says
export const IMAGE_HINT = 'JPG, PNG, WEBP · tối đa 15MB';

// Post images are uploaded as they are (posters and covers are compressed first): Cloudinary takes images up to 10MB
export const POST_IMAGE_MAX_BYTES = 10_000_000;
export const POST_IMAGE_HINT = 'JPG, PNG, WEBP · tối đa 10MB';

/** Error text of an image file, or '' when it can be used (or when there is no file). */
export function image_file_error(file: File | null | undefined, maxBytes: number = IMAGE_MAX_BYTES): string {
  if (!file) return '';
  if (!IMAGE_ACCEPT.split(',').includes(file.type)) return 'Chỉ nhận ảnh JPG, PNG hoặc WEBP';
  if (file.size > maxBytes) return `Ảnh phải nhỏ hơn ${Math.round(maxBytes / 1_000_000)}MB`;
  return '';
}
