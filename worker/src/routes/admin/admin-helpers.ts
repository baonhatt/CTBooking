import { configureEmailBrand } from '../../../../server/lib/email-layout';
import { Context } from 'hono';
import { sendMail } from '../../../../server/routes/mail-service';
import { uploadCloudinaryImageDataURI, deleteCloudinaryImage, getPublicIdFromUrl, hasCloudinary } from '../../utils';

export function getRestrictBranchIds(c: Context): number[] | null {
  const isSuperAdmin = c.get('isSuperAdmin');
  const staffBranchIds = (c.get('staffBranchIds') as number[] | undefined) || [];
  return isSuperAdmin ? null : staffBranchIds;
}

export function getMailer(c: Context) {
  configureEmailBrand(c.env);
  return async (to: string, subject: string, html: string) => {
    const res = await sendMail(to, subject, html, c.env);
    if (res.ok) console.log(`[AdminMailer] Sent to ${to} via ${res.provider}`);
    return res;
  };
}

export const UPLOAD_FAILED_MESSAGE = 'Tải ảnh lên thất bại, vui lòng thử lại';
export const UPLOAD_NOT_CONFIGURED_MESSAGE = 'Chưa cấu hình nơi lưu ảnh (Cloudinary), không thể tải ảnh lên';

function uploadError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

export const getCloudHelpers = (c: Context, env: any) => {
  return {
    // Uploads the image and answers its Cloudinary url. A failure throws (502, or 503 without Cloudinary) so the
    // caller saves nothing and the user sees the error; the base64 data is never returned to be stored as the url.
    uploader: async (base64: string, folder: string) => {
      if (!hasCloudinary(env)) throw uploadError(503, UPLOAD_NOT_CONFIGURED_MESSAGE);
      let url = '';
      try {
        const res = await uploadCloudinaryImageDataURI(env, base64, folder);
        url = res.url;
      } catch (err) {
        console.error('[Uploader] Cloudinary upload failed:', err);
        throw uploadError(502, UPLOAD_FAILED_MESSAGE);
      }
      if (!/^https?:\/\//i.test(url)) {
        console.error('[Uploader] Cloudinary answered without an image url');
        throw uploadError(502, UPLOAD_FAILED_MESSAGE);
      }
      return { url };
    },
    // Deletes a stored file. Callers often do not wait for it (the save answers at once), and a Worker stops work that
    // is still running after the response: the delete is handed to waitUntil so it finishes even then (02/12, B27 on
    // preview left the image on Cloudinary). Never throws.
    deleter: (url: string, type: 'image' | 'video' = 'image'): Promise<void> => {
      const work = (async () => {
        try {
          const publicId = getPublicIdFromUrl(url);
          if (publicId && hasCloudinary(env)) {
            await deleteCloudinaryImage(env, publicId, type);
          }
        } catch (err) {
          console.warn('[Deleter] Cloudinary delete warning:', err);
        }
      })();
      keepAliveAfterResponse(c, work);
      return work;
    }
  };
};

/** Lets the work finish after the response is sent (Workers waitUntil); outside a Worker request it just runs */
function keepAliveAfterResponse(c: Context, work: Promise<unknown>) {
  try {
    c.executionCtx?.waitUntil?.(work);
  } catch {
    // no execution context (tests, scripts): the promise still runs
  }
}
