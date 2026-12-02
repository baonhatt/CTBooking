import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { RefreshCw, Wrench } from 'lucide-react';
import iconCine from '@/assets/images/iconCine.svg';
import {
  fetchAdminMaintenance,
  getAdminMaintenance,
  startAdminMaintenanceCheck,
  subscribeAdminMaintenance
} from '@/lib/maintenance';

// Shows the admin maintenance page instead of the admin while maintenance is on (C11): when GET /api/maintenance
// says admin = true at load, or as soon as any admin API answers 503 maintenance (the login page included).
// At load nothing of the admin is painted until that check answers (at most 1.5 seconds; C11b): the admin is mounted
// but hidden, so its session check runs at the same time, and an admin under maintenance never flashes its layout.
// The page checks again every minute and with "Thử lại", and reloads the admin once maintenance is over.

// How often the maintenance page asks whether maintenance is over
const RECHECK_INTERVAL_MS = 60_000;

export function AdminMaintenanceGate({ children }: { children: React.ReactNode }) {
  const maintenance = useSyncExternalStore(subscribeAdminMaintenance, getAdminMaintenance);
  const [startupChecked, setStartupChecked] = useState(false);

  // At load: an admin under maintenance shows the page straight away (a failed check leaves the admin as usual)
  useEffect(() => {
    let active = true;
    void startAdminMaintenanceCheck().finally(() => {
      if (active) setStartupChecked(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (maintenance.on) return <AdminMaintenancePage />;
  return (
    <>
      {!startupChecked && <div className="min-h-screen bg-slate-50" aria-busy="true" />}
      {/* Mounted at once (its session check starts now), shown only after the maintenance check */}
      <div style={{ display: startupChecked ? 'contents' : 'none' }}>{children}</div>
    </>
  );
}

function AdminMaintenancePage() {
  const [checking, setChecking] = useState(false);

  // Maintenance over: reload, so every screen and the session check start fresh
  const checkNow = useCallback(async () => {
    setChecking(true);
    const adminOn = await fetchAdminMaintenance();
    setChecking(false);
    if (adminOn === false) window.location.reload();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => void checkNow(), RECHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [checkNow]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mb-6 flex items-center justify-center gap-2">
          <img src={iconCine} alt="" className="h-9 w-9" />
          <span className="text-sm font-black tracking-widest text-slate-800">CINESPHERE</span>
        </div>

        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
          <Wrench className="h-7 w-7" />
        </div>

        <h1 className="text-xl font-bold text-slate-900">Hệ thống quản trị đang bảo trì</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Chúng tôi đang nâng cấp hệ thống, bạn tạm thời chưa dùng được trang quản trị. Trang sẽ tự mở lại khi bảo trì
          xong.
        </p>

        <button
          type="button"
          onClick={() => void checkNow()}
          disabled={checking}
          className="mt-6 inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
          {checking ? 'Đang kiểm tra...' : 'Thử lại'}
        </button>
        <p className="mt-3 text-xs text-slate-400">Tự kiểm tra lại mỗi phút.</p>
      </div>
    </div>
  );
}
