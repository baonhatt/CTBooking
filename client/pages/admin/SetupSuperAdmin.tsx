import { useState } from 'react';
import { AuthShell, AuthField, AuthError, AuthSubmitButton, AUTH_INPUT } from '@/components/admin/auth/AuthShell';
import { ADMIN_BTN_GHOST } from '@/components/admin/common/adminTokens';
import { Input } from '@/components/ui/input';
import { setupSuperAdmin } from '@/lib/api/admin';
import { Lock, Mail, User, ArrowRight, CheckCircle2 } from 'lucide-react';

export default function SetupSuperAdminPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullname, setFullname] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const DEFAULT_CREDENTIALS = {
    email: 'admin@cinesphere.com',
    password: 'admin123',
    fullname: 'Siêu quản trị'
  };

  const useDefaults = () => {
    setEmail(DEFAULT_CREDENTIALS.email);
    setPassword(DEFAULT_CREDENTIALS.password);
    setFullname(DEFAULT_CREDENTIALS.fullname);
  };

  async function handleSetup(e?: React.FormEvent) {
    e?.preventDefault();
    try {
      setLoading(true);
      setError('');

      const data = await setupSuperAdmin({ email, password, fullname });

      if (data.status === 'success') {
        setSuccess(true);
        setTimeout(() => window.location.reload(), 2000);
      } else {
        setError(data.message || 'Không tạo được tài khoản');
      }
    } catch (err: any) {
      setError(err?.message || 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
    } finally {
      setLoading(false);
    }
  }

  if (success) {
    return (
      <AuthShell badge="Thiết lập lần đầu" title="Đã tạo tài khoản siêu quản trị" description="Đang chuyển tới trang đăng nhập...">
        <div className="flex justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="h-8 w-8" />
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      badge="Thiết lập lần đầu"
      title="Tạo tài khoản siêu quản trị"
      description="Tài khoản đầu tiên, có mọi quyền trong trang quản trị"
    >
      <form onSubmit={handleSetup} className="space-y-4">
        <AuthField label="Email đăng nhập" icon={Mail}>
          <Input
            type="email"
            placeholder="admin@cinesphere.com"
            className={AUTH_INPUT}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </AuthField>

        <AuthField label="Họ và tên" icon={User}>
          <Input
            type="text"
            placeholder="Siêu quản trị"
            className={AUTH_INPUT}
            value={fullname}
            onChange={(e) => setFullname(e.target.value)}
            required
          />
        </AuthField>

        <AuthField label="Mật khẩu" icon={Lock}>
          <Input
            type="password"
            placeholder="••••••••"
            className={AUTH_INPUT}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </AuthField>

        <AuthError message={error} />

        <AuthSubmitButton loading={loading} busyText="Đang tạo tài khoản...">
          <span>Tạo tài khoản</span>
          <ArrowRight className="h-4 w-4" />
        </AuthSubmitButton>

        <button type="button" onClick={useDefaults} className={`${ADMIN_BTN_GHOST} w-full`}>
          Dùng thông tin mặc định
        </button>
      </form>
    </AuthShell>
  );
}

