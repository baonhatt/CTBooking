import { announceMaintenance, isMaintenanceReply } from '@/lib/maintenance';
import { siteConfig } from '@/config/site';
import { clearCustomerProfile } from '@/lib/customer-session';
import { serverFetchSignal } from '@/lib/api/server-timeout';

// Sử dụng biến môi trường Next.js thay vì Vite syntax
// Trong SSR (Server-Side Rendering), luôn dùng NEXT_PUBLIC_API_URL để gọi API
let API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? '';

// Override for preview environment if env var not set
if (!API_BASE_URL && typeof window !== 'undefined') {
  const hostname = window.location.hostname;
  const isPreviewSite =
    hostname === 'preview.cinesphere.com.vn' ||
    (hostname.includes('preview') && hostname.endsWith('.pages.dev') && !hostname.includes('cinema-pages.pages.dev'));
  if (isPreviewSite) {
    API_BASE_URL = 'https://api-preview.cinesphere.com.vn';
  }
}

// Export for other modules to import
export { API_BASE_URL };

// SERVER_BASE_URL dùng cho server-side API calls (IPN callbacks, v.v.)
export const SERVER_BASE_URL =
  process.env.NEXT_PUBLIC_SERVER_BASE_URL ?? process.env.NEXT_PUBLIC_API_URL ?? API_BASE_URL;

export function buildUrl(path: string) {
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
}

// Shown when the request never reached the API (no network, server down): the browser's own text is English
const NETWORK_ERROR_MESSAGE = 'Không kết nối được, vui lòng kiểm tra mạng và thử lại.';
const FALLBACK_ERROR_MESSAGE = 'Đã có lỗi xảy ra, vui lòng thử lại.';

// The API answers errors with { message } or, on some routes, { error }; null when the reply carries neither
async function readErrorMessage(res: Response): Promise<string | null> {
  try {
    const errorData = await res.json();
    if (typeof errorData?.message === 'string' && errorData.message) return errorData.message;
    if (typeof errorData?.error === 'string' && errorData.error) return errorData.error;
  } catch {
    // The body is empty or not JSON
  }
  return null;
}

export async function request<T>(path: string, init: RequestInit = {}) {
  const url = buildUrl(path);

  // The customer session is the HttpOnly session_token cookie set by the API at login. The browser sends it by itself
  // (credentials: 'include'); page scripts never see or send the token.
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      // A server-side call (a page being drawn) gives up after a short wait (server-timeout.ts)
      signal: serverFetchSignal(init.signal),
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        // Thêm User-Agent để giúp SEO bot nhận diện request
        ...(typeof window === 'undefined' && {
          'User-Agent': `Mozilla/5.0 (compatible; CinesphereBot/1.0; +${siteConfig.domain})`
        }),
        ...(init.headers || {})
      }
    });
  } catch (err) {
    // fetch rejects with a TypeError ("Failed to fetch", "Load failed", "NetworkError ...") when the request could not
    // be sent. Anything else, such as the AbortError of a caller's AbortController, goes back to the caller unchanged.
    if (err instanceof TypeError) throw new Error(NETWORK_ERROR_MESSAGE);
    throw err;
  }
  if (!res.ok) {
    // The site is under maintenance: the gate shows the maintenance page (lib/maintenance.ts)
    if (await isMaintenanceReply(res)) announceMaintenance();
    const serverMessage = await readErrorMessage(res);


    // Xử lý interceptor 401 và 403 tập trung
    if (typeof window !== 'undefined') {
      if (res.status === 401) {
        // Loại trừ các API liên quan đến auth để tránh vòng lặp hoặc lỗi redirect
        const authPaths = [
          '/api/login',
          '/api/register',
          '/api/validate-otp',
          '/api/resend-otp',
          '/api/forget-password',
          '/api/reset-password'
        ];
        
        const isAuthApi = authPaths.some((p) => path.includes(p));

        if (!isAuthApi) {
          // The session has ended on the server: forget the profile shown in the header. No /api/logout call is needed.
          clearCustomerProfile();

          // Dispatch event để UI cập nhật (ví dụ useAuthState)
          window.dispatchEvent(new Event('user-auth-changed'));
          
          // Mở Login dialog qua global event
          window.dispatchEvent(new CustomEvent('open-login-dialog', { 
            detail: { message: 'Bạn đã bị đăng xuất. Vui lòng đăng nhập lại để tiếp tục.' } 
          }));
        }
      } else if (res.status === 403 && !serverMessage) {
        // Only a bare 403 gets this toast: when the reply says why, the caller shows that sentence instead
        window.dispatchEvent(new CustomEvent('show-error-toast', {
          detail: { message: 'Bạn không có quyền thực hiện thao tác này.' }
        }));
      }
    }

    throw new Error(serverMessage || FALLBACK_ERROR_MESSAGE);
  }
  return (await res.json()) as T;
}
